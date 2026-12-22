import re
from dataclasses import asdict, dataclass, field
from typing import Any


@dataclass
class DocumentBlock:
    block_id: str
    kind: str
    text: str
    page: int | None = None
    bbox: list[float] | None = None
    level: int | None = None
    heading_path: list[str] = field(default_factory=list)
    source_ref: str = ""
    table: dict[str, Any] | None = None

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "DocumentBlock":
        return cls(
            block_id=str(data.get("block_id") or ""),
            kind=str(data.get("kind") or "paragraph"),
            text=str(data.get("text") or ""),
            page=data.get("page") if isinstance(data.get("page"), int) else None,
            bbox=[float(value) for value in data.get("bbox") or []] or None,
            level=data.get("level") if isinstance(data.get("level"), int) else None,
            heading_path=[str(value) for value in data.get("heading_path") or []],
            source_ref=str(data.get("source_ref") or ""),
            table=data.get("table") if isinstance(data.get("table"), dict) else None,
        )

    def render(self) -> str:
        location = []
        if self.page is not None:
            location.append(f"страница {self.page}")
        if self.heading_path:
            location.append("раздел: " + " > ".join(self.heading_path))
        header = f"[{self.block_id}; тип {self.kind}"
        if location:
            header += "; " + "; ".join(location)
        header += "]"
        return f"{header}\n{self.text}"


@dataclass
class ParsedDocument:
    text: str
    blocks: list[DocumentBlock]
    page_count: int | None = None
    parser: str = "legacy"

    def to_dict(self) -> dict[str, Any]:
        return {
            "version": 1,
            "parser": self.parser,
            "page_count": self.page_count,
            "text": self.text,
            "blocks": [asdict(block) for block in self.blocks],
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "ParsedDocument":
        blocks = [
            DocumentBlock.from_dict(item)
            for item in data.get("blocks") or []
            if isinstance(item, dict)
        ]
        text = str(data.get("text") or "")
        if not text or not blocks:
            raise ValueError("Кэш структуры документа повреждён")
        page_count = data.get("page_count")
        return cls(
            text=text,
            blocks=blocks,
            page_count=page_count if isinstance(page_count, int) else None,
            parser=str(data.get("parser") or "legacy"),
        )


def parsed_document_from_text(text: str, parser: str = "legacy") -> ParsedDocument:
    blocks: list[DocumentBlock] = []
    parts = [part.strip() for part in re.split(r"\n{2,}", text) if part.strip()]
    for index, part in enumerate(parts, start=1):
        blocks.append(
            DocumentBlock(
                block_id=f"block_{index:04d}",
                kind="paragraph",
                text=part,
            )
        )
    return ParsedDocument(text=text, blocks=blocks, parser=parser)
