"""Общие параметры и помощники пагинации списков реестров."""

from collections.abc import Sequence
from typing import Any

from fastapi import Query, Response

DEFAULT_PAGE_LIMIT = 200
MAX_PAGE_LIMIT = 1000


def page_limit(limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT)) -> int:
    return limit


def page_offset(offset: int = Query(default=0, ge=0)) -> int:
    return offset


def slice_page(items: Sequence[Any], limit: int, offset: int) -> tuple[list[Any], int]:
    """Возвращает страницу списка и общее число записей до ограничения."""
    return list(items[offset : offset + limit]), len(items)


def set_total_count(response: Response, total: int) -> None:
    """Помещает общее число записей в заголовок X-Total-Count."""
    response.headers["X-Total-Count"] = str(total)
