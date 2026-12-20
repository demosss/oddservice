from celery import Celery

from app.core.config import get_settings

settings = get_settings()

celery_app = Celery(
    "oep",
    broker=settings.celery_broker_url,
    include=["app.tasks.stage2"],
)

celery_app.conf.update(
    task_default_queue="oep",
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    task_always_eager=settings.celery_task_always_eager,
    task_eager_propagates=True,
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    broker_connection_retry_on_startup=True,
    timezone="UTC",
    enable_utc=True,
)
