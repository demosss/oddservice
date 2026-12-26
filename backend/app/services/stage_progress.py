from sqlalchemy.orm import Session

from app.db.models import StageProgress

STAGE_STATUSES = ("draft", "in_progress", "approved")


def mark_stage_in_progress(db: Session, project_id: int, stage: str | int) -> StageProgress:
    """Переводит этап из draft в in_progress при первом сохранении данных этапа."""
    stage_text = str(stage)
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project_id, StageProgress.stage == stage_text)
        .first()
    )
    if progress is None:
        progress = StageProgress(
            project_id=project_id,
            stage=stage_text,
            status="in_progress",
        )
        db.add(progress)
        db.flush()
        return progress
    if progress.status == "draft":
        progress.status = "in_progress"
        db.flush()
    return progress


__all__ = ["STAGE_STATUSES", "mark_stage_in_progress"]
