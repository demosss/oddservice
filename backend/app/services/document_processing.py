from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import NormativeDocument
from app.db.session import SessionLocal
from app.services.document_parser import (
    DocumentParseError,
    extract_text_from_stored_file,
    read_extracted_text,
    write_extracted_text,
)

PROCESSING_NOT_STARTED = "not_started"
PROCESSING_PENDING = "pending"
PROCESSING_RUNNING = "running"
PROCESSING_COMPLETED = "completed"
PROCESSING_FAILED = "failed"


def _set_processing(
    db: Session, document: NormativeDocument, status: str, message: str
) -> None:
    document.processing_status = status
    document.processing_message = message[:2000]
    document.updated_at = utcnow()
    db.commit()


def process_document(document_id: int) -> None:
    """Извлекает текст документа в воркере и сохраняет кэш для последующего анализа."""
    with SessionLocal() as db:
        document = db.get(NormativeDocument, document_id)
        if document is None:
            return
        if not document.source_file_path:
            _set_processing(
                db, document, PROCESSING_FAILED, "К документу не прикреплён файл"
            )
            return
        _set_processing(
            db, document, PROCESSING_RUNNING, "Извлечение текста документа..."
        )
        try:
            text = extract_text_from_stored_file(document.source_file_path)
            extracted_path = write_extracted_text(document.source_file_path, text)
            document.extracted_text_path = extracted_path
            _set_processing(
                db, document, PROCESSING_COMPLETED, "Текст документа извлечён"
            )
        except DocumentParseError as exc:
            _set_processing(db, document, PROCESSING_FAILED, str(exc))
        except Exception as exc:
            _set_processing(
                db,
                document,
                PROCESSING_FAILED,
                f"Внутренняя ошибка обработки документа: {exc}",
            )


def fail_document_processing(document_id: int, message: str) -> None:
    """Помечает обработку документа как завершившуюся ошибкой."""
    with SessionLocal() as db:
        document = db.get(NormativeDocument, document_id)
        if document is None:
            return
        _set_processing(db, document, PROCESSING_FAILED, message)


def ensure_extracted_text(db: Session, document: NormativeDocument) -> str:
    """Возвращает текст документа из кэша или извлекает его и сохраняет кэш."""
    if document.extracted_text_path:
        cached = read_extracted_text(document.extracted_text_path)
        if cached:
            if document.processing_status != PROCESSING_COMPLETED:
                document.processing_status = PROCESSING_COMPLETED
                document.processing_message = "Текст документа извлечён"
                document.updated_at = utcnow()
            return cached
    if not document.source_file_path:
        raise DocumentParseError("К документу не прикреплён файл")
    text = extract_text_from_stored_file(document.source_file_path)
    extracted_path = write_extracted_text(document.source_file_path, text)
    document.extracted_text_path = extracted_path
    document.processing_status = PROCESSING_COMPLETED
    document.processing_message = "Текст документа извлечён"
    document.updated_at = utcnow()
    return text


__all__ = [
    "PROCESSING_COMPLETED",
    "PROCESSING_FAILED",
    "PROCESSING_NOT_STARTED",
    "PROCESSING_PENDING",
    "PROCESSING_RUNNING",
    "ensure_extracted_text",
    "fail_document_processing",
    "process_document",
]
