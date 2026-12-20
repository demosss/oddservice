from app.core.celery_app import celery_app
from app.services.document_processing import process_document
from app.services.stage2_llm import run_stage2_analysis


@celery_app.task(name="stage2.process_document")
def process_document_task(document_id: int) -> None:
    """Извлекает текст документа этапа 2 в Celery-воркере."""
    process_document(document_id)


@celery_app.task(name="stage2.analyze_document")
def analyze_document_task(run_id: int) -> None:
    """Выполняет автоматический анализ документа этапа 2 в Celery-воркере."""
    run_stage2_analysis(run_id)


def enqueue_document_processing(document_id: int) -> None:
    """Ставит задачу извлечения текста документа в очередь."""
    process_document_task.delay(document_id)


def enqueue_stage2_analysis(run_id: int) -> None:
    """Ставит задачу автоматического анализа документа в очередь."""
    analyze_document_task.delay(run_id)
