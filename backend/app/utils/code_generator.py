"""Auto-code generators and collision-safe code allocation helpers."""

from typing import Callable


def gen_teacher_code(count: int) -> str:
    return f"GV{count + 1:03d}"


def gen_student_code(count: int) -> str:
    return f"HS{count + 1:03d}"


def gen_class_code(count: int) -> str:
    return f"LH{count + 1:03d}"


def allocate_unique_code(db, model, generator: Callable[[int], str], attempt_offset: int = 0) -> str:
    """Find the next unused sequential code for `model`, offsetting on IntegrityError retries."""
    count = db.query(model).count() + attempt_offset
    code = generator(count)
    while db.query(model.id).filter(model.code == code).first() is not None:
        count += 1
        code = generator(count)
    return code
