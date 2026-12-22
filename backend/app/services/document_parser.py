import io
import json
import re
import shutil
import subprocess
import tempfile
import uuid
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO
from xml.etree import ElementTree

import olefile
from bs4 import BeautifulSoup
from docx import Document as DocxDocument
from pypdf import PdfReader

from app.core.config import get_settings
from app.services.document_blocks import ParsedDocument, parsed_document_from_text

ALLOWED_EXTENSIONS = (
    ".docx",
    ".doc",
    ".pdf",
    ".txt",
    ".md",
    ".html",
    ".htm",
    ".rtf",
    ".odt",
    ".csv",
    ".json",
    ".xml",
)
ALLOWED_EXTENSIONS_LABEL = "docx, doc, pdf, txt, md, html, htm, rtf, odt, csv, json, xml"


class DocumentParseError(ValueError):
    """Ошибка загрузки или разбора файла документа."""


@dataclass(frozen=True)
class StoredDocumentFile:
    file_name: str
    relative_path: str
    extension: str
    size: int


def storage_root() -> Path:
    root = Path(get_settings().document_storage_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def _clean_filename(filename: str | None) -> str:
    name = Path((filename or "").replace("\\", "/")).name.strip()
    return name or "document"


UPLOAD_CHUNK_SIZE = 1024 * 1024


def _validate_upload_name(filename: str | None) -> tuple[str, str]:
    original_name = _clean_filename(filename)
    extension = Path(original_name).suffix.lower()
    if extension not in ALLOWED_EXTENSIONS:
        raise DocumentParseError(
            f"Формат файла «{extension or 'без расширения'}» не поддерживается. "
            f"Допустимые форматы: {ALLOWED_EXTENSIONS_LABEL}."
        )
    return original_name, extension


def save_upload_stream(
    project_id: int, filename: str | None, stream: BinaryIO
) -> StoredDocumentFile:
    """Потоково сохраняет загруженный файл документа, не читая его целиком в память."""
    settings = get_settings()
    original_name, extension = _validate_upload_name(filename)
    max_bytes = max(1, int(settings.document_max_size_mb)) * 1024 * 1024
    root = storage_root()
    project_dir = root / f"project_{project_id}"
    project_dir.mkdir(parents=True, exist_ok=True)
    stored_name = f"{uuid.uuid4().hex}{extension}"
    target = project_dir / stored_name
    size = 0
    try:
        if getattr(stream, "seekable", lambda: False)():
            stream.seek(0)
        with target.open("wb") as output:
            while True:
                chunk = stream.read(UPLOAD_CHUNK_SIZE)
                if not chunk:
                    break
                size += len(chunk)
                if size > max_bytes:
                    raise DocumentParseError(
                        f"Размер файла превышает допустимый предел {settings.document_max_size_mb} МБ"
                    )
                output.write(chunk)
        if size == 0:
            raise DocumentParseError("Загруженный файл пуст")
    except Exception:
        target.unlink(missing_ok=True)
        raise
    return StoredDocumentFile(
        file_name=original_name,
        relative_path=target.relative_to(root).as_posix(),
        extension=extension,
        size=size,
    )


def save_upload(project_id: int, filename: str | None, content: bytes) -> StoredDocumentFile:
    """Сохраняет загруженный файл документа из буфера в каталог хранения проекта."""
    return save_upload_stream(project_id, filename, io.BytesIO(content))


def resolve_path(relative_path: str) -> Path:
    root = storage_root()
    target = (root / relative_path).resolve()
    try:
        target.relative_to(root)
    except ValueError as exc:
        raise DocumentParseError("Недопустимый путь к файлу документа") from exc
    if not target.is_file():
        raise DocumentParseError("Файл документа не найден в хранилище")
    return target


def delete_stored_file(relative_path: str | None) -> None:
    if not relative_path:
        return
    try:
        target = resolve_path(relative_path)
    except DocumentParseError:
        return
    target.unlink(missing_ok=True)


def suggest_title(filename: str | None) -> str:
    stem = Path(_clean_filename(filename)).stem
    title = re.sub(r"[_]+", " ", stem).strip()
    return title or "Документ"


def _decode_bytes(data: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "cp1251", "koi8-r"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    return data.decode("cp1251", errors="replace")


def _extract_plain(path: Path) -> str:
    return _decode_bytes(path.read_bytes())


def _extract_html(path: Path) -> str:
    soup = BeautifulSoup(_decode_bytes(path.read_bytes()), "html.parser")
    for tag in soup(["script", "style", "noscript"]):
        tag.decompose()
    return soup.get_text("\n", strip=True)


def _extract_docx(path: Path) -> str:
    document = DocxDocument(str(path))
    lines: list[str] = []
    for paragraph in document.paragraphs:
        text = paragraph.text.strip()
        if text:
            lines.append(text)
    for table in document.tables:
        for row in table.rows:
            cells = [cell.text.strip() for cell in row.cells]
            line = " | ".join(cell for cell in cells if cell)
            if line:
                lines.append(line)
    return "\n".join(lines)


def _extract_odt(path: Path) -> str:
    with zipfile.ZipFile(path) as archive:
        if "content.xml" not in archive.namelist():
            raise DocumentParseError("Файл ODT не содержит content.xml")
        content = archive.read("content.xml")
    root = ElementTree.fromstring(content)
    lines: list[str] = []
    for element in root.iter():
        tag = str(element.tag)
        if tag.endswith("}p") or tag.endswith("}h"):
            text = "".join(element.itertext()).strip()
            if text:
                lines.append(text)
    return "\n".join(lines)


def _extract_pdf(path: Path) -> str:
    reader = PdfReader(str(path))
    pages: list[str] = []
    for page in reader.pages:
        text = (page.extract_text() or "").strip()
        if text:
            pages.append(text)
    if not pages:
        raise DocumentParseError(
            "PDF не содержит текстового слоя. Выполните OCR и загрузите документ повторно"
        )
    return "\n\n".join(pages)


def _extract_rtf(path: Path) -> str:
    raw = _decode_bytes(path.read_bytes())
    try:
        from striprtf.striprtf import rtf_to_text  # type: ignore[import-not-found]

        return rtf_to_text(raw)
    except Exception:
        text = re.sub(r"\\par[d]?", "\n", raw)
        text = re.sub(r"\\[a-zA-Z]+-?\d* ?", "", text)
        text = text.replace("{", "").replace("}", "")
        return text


def _extract_doc_with_converters(path: Path) -> str | None:
    for executable in ("soffice", "libreoffice"):
        candidate = shutil.which(executable)
        if not candidate:
            continue
        with tempfile.TemporaryDirectory() as tmp_dir:
            try:
                subprocess.run(
                    [
                        candidate,
                        "--headless",
                        "--convert-to",
                        "docx",
                        "--outdir",
                        tmp_dir,
                        str(path),
                    ],
                    check=False,
                    capture_output=True,
                    timeout=90,
                )
            except (OSError, subprocess.SubprocessError):
                continue
            converted = list(Path(tmp_dir).glob("*.docx"))
            if converted:
                return _extract_docx(converted[0])
    for executable in ("antiword", "catdoc"):
        candidate = shutil.which(executable)
        if not candidate:
            continue
        try:
            result = subprocess.run(
                [candidate, str(path)],
                check=False,
                capture_output=True,
                timeout=90,
            )
        except (OSError, subprocess.SubprocessError):
            continue
        if result.returncode == 0 and result.stdout:
            return _decode_bytes(result.stdout)
    return None


def _extract_doc_fallback(path: Path) -> str:
    if not olefile.isOleFile(str(path)):
        raise DocumentParseError(
            "Файл .doc повреждён или не является документом Word. Преобразуйте его в .docx"
        )
    with olefile.OleFileIO(str(path)) as ole:
        if not ole.exists("WordDocument"):
            raise DocumentParseError(
                "Не удалось разобрать файл .doc. Преобразуйте его в .docx или установите LibreOffice"
            )
        data = ole.openstream("WordDocument").read()
    pattern = r"[А-Яа-яЁёA-Za-z0-9][А-Яа-яЁёA-Za-z0-9 .,;:()\-–\"'«»\n]{3,}"
    candidates: list[tuple[int, str]] = []
    for encoding in ("cp1251", "utf-16-le"):
        decoded = data.decode(encoding, errors="ignore")
        fragments = re.findall(pattern, decoded)
        text = "\n".join(fragment.strip() for fragment in fragments if fragment.strip())
        letters = len(re.findall(r"[А-Яа-яЁёA-Za-z]", text))
        candidates.append((letters, text))
    letters, text = max(candidates, key=lambda item: item[0])
    if len(text) < 50 or letters < 30:
        raise DocumentParseError(
            "Не удалось разобрать файл .doc. Преобразуйте его в .docx или установите LibreOffice"
        )
    return text


def _extract_doc(path: Path) -> str:
    converted = _extract_doc_with_converters(path)
    if converted and converted.strip():
        return converted
    return _extract_doc_fallback(path)


def extract_text(path: Path, extension: str | None = None) -> str:
    """Извлекает текст из файла документа по расширению."""
    ext = (extension or path.suffix).lower()
    try:
        if ext in (".txt", ".md", ".csv", ".json", ".xml"):
            text = _extract_plain(path)
        elif ext in (".html", ".htm"):
            text = _extract_html(path)
        elif ext == ".docx":
            text = _extract_docx(path)
        elif ext == ".odt":
            text = _extract_odt(path)
        elif ext == ".pdf":
            text = _extract_pdf(path)
        elif ext == ".rtf":
            text = _extract_rtf(path)
        elif ext == ".doc":
            text = _extract_doc(path)
        else:
            raise DocumentParseError(
                f"Формат файла «{ext or 'без расширения'}» не поддерживается"
            )
    except DocumentParseError:
        raise
    except Exception as exc:
        raise DocumentParseError(f"Не удалось разобрать документ: {exc}") from exc
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.split("\n")]
    normalized = "\n".join(lines)
    normalized = re.sub(r"\n{3,}", "\n\n", normalized).strip()
    if not normalized:
        raise DocumentParseError("Не удалось извлечь текст из документа")
    return normalized


def extract_text_from_stored_file(relative_path: str) -> str:
    target = resolve_path(relative_path)
    return extract_text(target, target.suffix.lower())


def extracted_text_relative_path(source_relative_path: str) -> str:
    """Возвращает относительный путь кэша извлечённого текста документа."""
    return f"{source_relative_path}.extracted.txt"


def write_extracted_text(source_relative_path: str, text: str) -> str:
    """Сохраняет извлечённый текст рядом с исходным файлом и возвращает относительный путь."""
    source = resolve_path(source_relative_path)
    target = source.with_name(f"{source.name}.extracted.txt")
    target.write_text(text, encoding="utf-8")
    return target.relative_to(storage_root()).as_posix()


def read_extracted_text(relative_path: str | None) -> str | None:
    """Читает кэш извлечённого текста. Возвращает None, если кэш отсутствует."""
    if not relative_path:
        return None
    try:
        target = resolve_path(relative_path)
        text = target.read_text(encoding="utf-8")
    except (DocumentParseError, OSError, UnicodeDecodeError):
        return None
    return text or None


def extract_document(path: Path, extension: str | None = None) -> ParsedDocument:
    ext = (extension or path.suffix).lower()
    if ext == ".pdf":
        from app.services.docling_parser import parse_pdf

        return parse_pdf(path)
    text = extract_text(path, ext)
    return parsed_document_from_text(text, parser=f"legacy:{ext.lstrip('.')}")


def extract_document_from_stored_file(relative_path: str) -> ParsedDocument:
    target = resolve_path(relative_path)
    return extract_document(target, target.suffix.lower())


def extracted_blocks_relative_path(source_relative_path: str) -> str:
    return f"{source_relative_path}.extracted.json"


def write_extracted_blocks(source_relative_path: str, document: ParsedDocument) -> str:
    source = resolve_path(source_relative_path)
    target = source.with_name(f"{source.name}.extracted.json")
    target.write_text(
        json.dumps(document.to_dict(), ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return target.relative_to(storage_root()).as_posix()


def write_extracted_document(source_relative_path: str, document: ParsedDocument) -> str:
    text_path = write_extracted_text(source_relative_path, document.text)
    write_extracted_blocks(source_relative_path, document)
    return text_path


def read_extracted_blocks(relative_path: str | None) -> ParsedDocument | None:
    if not relative_path:
        return None
    try:
        target = resolve_path(relative_path)
        payload = json.loads(target.read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            return None
        return ParsedDocument.from_dict(payload)
    except (DocumentParseError, OSError, UnicodeDecodeError, ValueError):
        return None


__all__ = [
    "ALLOWED_EXTENSIONS",
    "ALLOWED_EXTENSIONS_LABEL",
    "DocumentParseError",
    "StoredDocumentFile",
    "delete_stored_file",
    "extract_document",
    "extract_document_from_stored_file",
    "extract_text",
    "extract_text_from_stored_file",
    "extracted_blocks_relative_path",
    "extracted_text_relative_path",
    "read_extracted_blocks",
    "read_extracted_text",
    "resolve_path",
    "save_upload",
    "save_upload_stream",
    "storage_root",
    "suggest_title",
    "write_extracted_document",
    "write_extracted_blocks",
    "write_extracted_text",
]
