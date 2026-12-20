PROJECT_ROLES = ("owner", "manager", "analyst", "expert", "reviewer", "viewer")

ROLE_LABELS = {
    "owner": "Владелец",
    "manager": "Руководитель",
    "analyst": "Аналитик",
    "expert": "Эксперт",
    "reviewer": "Рецензент",
    "viewer": "Наблюдатель",
}

# Роли, которым разрешено изменять содержимое проекта.
EDIT_ROLES = ("owner", "manager", "analyst")
# Роли, которым разрешено управлять проектом и участниками.
MANAGE_ROLES = ("owner", "manager")
# Роли, которым разрешено оставлять экспертные оценки и замечания.
CONTRIBUTE_ROLES = ("owner", "manager", "analyst", "expert", "reviewer")

GLOBAL_ROLES = ("admin", "user")
