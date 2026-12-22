import re
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.core.config import get_settings
from app.services.document_blocks import DocumentBlock, ParsedDocument
from app.services.document_parser import DocumentParseError

_WS_RE = re.compile(r"\s+")
_CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f�]")


@lru_cache
def _converter():
    try:
        from docling.datamodel.base_models import InputFormat
        from docling.datamodel.pipeline_options import PdfPipelineOptions
        from docling.document_converter import DocumentConverter, PdfFormatOption
    except ImportError as exc:
        raise DocumentParseError(
            "Не удалось разобрать документ: Docling не установлен в Celery worker"
        ) from exc

    settings = get_settings()
    options = PdfPipelineOptions()
    options.do_ocr = settings.docling_do_ocr
    options.do_table_structure = True
    options.table_structure_options.do_cell_matching = True
    options.generate_page_images = False
    options.generate_picture_images = False
    return DocumentConverter(
        format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=options)}
    )


def _clean(text: str) -> str:
    return _WS_RE.sub(" ", _CONTROL_RE.sub(" ", text or "")).strip()


def _clean_code(text: str) -> str:
    return _CONTROL_RE.sub("", text or "").strip()


def _provenance(item: Any) -> tuple[int | None, list[float] | None]:
    provenance = getattr(item, "prov", None) or []
    if not provenance:
        return None, None
    source = provenance[0]
    raw_page = getattr(source, "page_no", None)
    page = int(raw_page) if isinstance(raw_page, int) else None
    raw_bbox = getattr(source, "bbox", None)
    if raw_bbox is None:
        return page, None
    try:
        bbox = [float(raw_bbox.l), float(raw_bbox.t), float(raw_bbox.r), float(raw_bbox.b)]
    except (AttributeError, TypeError, ValueError):
        return page, None
    return page, bbox


class _Extractor:
    def __init__(self, document: Any):
        self.document = document
        self.blocks: list[DocumentBlock] = []
        self.headings: list[str] = []

    def _append(self, **values: Any) -> None:
        self.blocks.append(
            DocumentBlock(block_id=f"block_{len(self.blocks) + 1:04d}", **values)
        )

    def run(self) -> list[DocumentBlock]:
        from docling_core.types.doc import DocItemLabel, PictureItem, TableItem

        skip_labels = {DocItemLabel.PAGE_HEADER, DocItemLabel.PAGE_FOOTER}
        for item, _level in self.document.iterate_items(traverse_pictures=False):
            if item.label in skip_labels or isinstance(item, PictureItem):
                continue
            if isinstance(item, TableItem):
                self._table(item)
            elif item.label == DocItemLabel.FORMULA:
                text = _clean_code(getattr(item, "text", ""))
                if text:
                    self._append_text("code", text, item)
            elif item.label == DocItemLabel.CODE:
                text = _clean_code(getattr(item, "text", ""))
                if text:
                    self._append_text("code", text, item)
            elif hasattr(item, "text"):
                self._text(item)
        return self.blocks

    def _append_text(self, kind: str, text: str, item: Any, level: int | None = None) -> None:
        page, bbox = _provenance(item)
        self._append(
            kind=kind,
            text=text,
            page=page,
            bbox=bbox,
            level=level,
            heading_path=list(self.headings),
            source_ref=str(getattr(item, "self_ref", "") or ""),
        )

    def _text(self, item: Any) -> None:
        from docling_core.types.doc import DocItemLabel

        text = _clean(item.text)
        if not text:
            return
        label = item.label
        if label == DocItemLabel.TITLE:
            self._append_text("title", text, item, level=0)
        elif label == DocItemLabel.SECTION_HEADER:
            level = max(1, int(getattr(item, "level", 1) or 1))
            self._append_text("heading", text, item, level=level)
            self.headings = self.headings[: level - 1]
            self.headings.append(text)
        elif label == DocItemLabel.LIST_ITEM:
            self._append_text("list_item", text, item)
        elif label == DocItemLabel.CAPTION:
            self._append_text("caption", text, item)
        elif label == DocItemLabel.FOOTNOTE:
            self._append_text("footnote", text, item)
        else:
            self._append_text("paragraph", text, item)

    def _table(self, item: Any) -> None:
        data = item.data
        cells: list[dict[str, Any]] = []
        rows: dict[int, list[tuple[int, str]]] = {}
        for cell in data.table_cells:
            text = _clean(cell.text)
            row = int(cell.start_row_offset_idx)
            col = int(cell.start_col_offset_idx)
            cells.append(
                {
                    "text": text,
                    "row": row,
                    "col": col,
                    "row_span": max(1, int(cell.end_row_offset_idx) - row),
                    "col_span": max(1, int(cell.end_col_offset_idx) - col),
                    "is_header": bool(cell.column_header),
                }
            )
            if text:
                rows.setdefault(row, []).append((col, text))
        lines = [
            " | ".join(text for _col, text in sorted(values))
            for _row, values in sorted(rows.items())
        ]
        if not lines:
            return
        page, bbox = _provenance(item)
        self._append(
            kind="table",
            text="\n".join(lines),
            page=page,
            bbox=bbox,
            heading_path=list(self.headings),
            source_ref=str(getattr(item, "self_ref", "") or ""),
            table={
                "n_rows": int(data.num_rows),
                "n_cols": int(data.num_cols),
                "cells": cells,
            },
        )


def parse_pdf(path: Path) -> ParsedDocument:
    try:
        result = _converter().convert(path)
        document = result.document
        blocks = _Extractor(document).run()
        if not blocks:
            raise DocumentParseError(
                "Не удалось извлечь текст из PDF. Для скана включите DOCLING_DO_OCR=true"
            )
        text = "\n\n".join(block.text for block in blocks)
        return ParsedDocument(
            text=text,
            blocks=blocks,
            page_count=len(document.pages),
            parser="docling",
        )
    except DocumentParseError:
        raise
    except Exception as exc:
        raise DocumentParseError(f"Не удалось разобрать документ: {exc}") from exc
