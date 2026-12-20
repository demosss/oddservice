from sqlalchemy.orm import Session

from app.db.models import TransportProfile
from app.services.builtin_profiles import BUILTIN_PROFILES


def seed_transport_profiles(db: Session) -> dict[str, int]:
    """Идемпотентно создаёт и обновляет встроенные профили видов транспорта."""
    created = 0
    updated = 0
    for item in BUILTIN_PROFILES:
        profile = db.query(TransportProfile).filter(TransportProfile.code == item["code"]).first()
        if profile is None:
            profile = TransportProfile(
                code=item["code"],
                name=item["name"],
                description=item["description"],
                is_builtin=True,
                config=item["config"],
            )
            db.add(profile)
            created += 1
        else:
            if not profile.is_builtin:
                continue
            profile.name = item["name"]
            profile.description = item["description"]
            profile.config = item["config"]
            updated += 1
    db.commit()
    return {"created": created, "updated": updated, "total": len(BUILTIN_PROFILES)}
