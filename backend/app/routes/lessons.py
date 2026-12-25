from fastapi import APIRouter

from .lessons_read import router as read_router
from .lessons_shared import (  # noqa: F401 (public for tests/tools)
    _compute_recurring_dates,
    _save_lesson_students,
)
from .lessons_write import router as write_router
from .lessons_write import update_lesson  # noqa: F401 (public for tests/tools)

# Read routes first so static paths such as /conflicts resolve before /{id}.
router = APIRouter()
router.include_router(read_router)
router.include_router(write_router)
