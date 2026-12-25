"""Tests for teacher payroll detail API, Decimal snapshot matching summary, and RBAC self-scope."""

from __future__ import annotations

from datetime import time, timedelta
import json
import uuid

from app.middleware.auth import get_password_hash
from app.models.class_ import Class_
from app.models.lesson import Lesson
from app.models.subject import Subject
from app.models.teacher import Teacher
from app.models.user import User
from app.utils.time import vn_today
from tests.helpers import get_auth_headers


def test_payroll_detail_matches_summary_decimal_math_and_rbac(client, db_session):
    admin_headers = get_auth_headers("admin")
    tag = uuid.uuid4().hex[:6]
    today = vn_today()
    start = today - timedelta(days=5)
    end = today + timedelta(days=2)

    sbj = Subject(name=f"Toán {tag}", calendar_color="#2563EB")
    t1 = Teacher(code=f"GV_PD1_{tag}", full_name=f"Thầy Hùng {tag}", status="active", hourly_rate=200000)
    t2 = Teacher(code=f"GV_PD2_{tag}", full_name=f"Cô Mai {tag}", status="active", hourly_rate=250000)
    cls = Class_(code=f"PD_CLS_{tag}", name=f"Lớp Lương {tag}", status="active", default_fee=150000)
    db_session.add_all([sbj, t1, t2, cls])
    db_session.flush()

    # Completed past lesson with snapshot pay_rate=240000 overriding current 200000 (90m = 1.5h -> 360,000)
    l_snap = Lesson(
        class_id=cls.id,
        subject_id=sbj.id,
        teacher_id=t1.id,
        date=today - timedelta(days=2),
        start_time=time(17, 0),
        end_time=time(18, 30),
        status="completed",
        teacher_pay_rate=240000,
    )
    # Completed today lesson falling back to teacher.hourly_rate=200000 (90m = 1.5h -> 300,000)
    l_curr = Lesson(
        class_id=cls.id,
        subject_id=sbj.id,
        teacher_id=t1.id,
        date=today,
        start_time=time(18, 30),
        end_time=time(20, 0),
        status="completed",
        teacher_pay_rate=None,
    )
    # Scheduled / cancelled / future completed lessons must be excluded
    l_sched = Lesson(
        class_id=cls.id,
        teacher_id=t1.id,
        date=today - timedelta(days=1),
        start_time=time(17, 0),
        end_time=time(18, 30),
        status="scheduled",
    )
    l_future = Lesson(
        class_id=cls.id,
        teacher_id=t1.id,
        date=today + timedelta(days=1),
        start_time=time(17, 0),
        end_time=time(18, 30),
        status="completed",
    )
    db_session.add_all([l_snap, l_curr, l_sched, l_future])

    teacher_user = User(
        username=f"gv_pay_{tag}",
        email=f"gv_pay_{tag}@test.com",
        full_name="Tài khoản GV",
        role="teacher",
        teacher_id=t1.id,
        is_active=True,
        password_hash=get_password_hash("Password123!"),
        permissions_json=json.dumps(["VIEW_DASHBOARD", "VIEW_FINANCIAL"]),
    )
    db_session.add(teacher_user)
    db_session.commit()

    # 1. Summary vs detail total_pay consistency
    res_sum = client.get(
        f"/teachers/payroll/summary?start_date={start.isoformat()}&end_date={end.isoformat()}&teacher_id={t1.id}",
        headers=admin_headers,
    )
    assert res_sum.status_code == 200, res_sum.text
    summary_items = res_sum.json()["summaries"]
    assert len(summary_items) == 1

    res_det = client.get(
        f"/teachers/{t1.id}/payroll/detail?start_date={start.isoformat()}&end_date={end.isoformat()}",
        headers=admin_headers,
    )
    assert res_det.status_code == 200, res_det.text
    detail = res_det.json()
    assert detail["session_count"] == 2
    assert detail["total_minutes"] == 180
    assert detail["total_pay"] == 660000
    assert detail["total_pay"] == summary_items[0]["total_pay"]
    assert detail["sessions"][0]["hourly_rate"] == 240000.0
    assert detail["sessions"][1]["hourly_rate"] == 200000.0

    # 2. Teacher can read own detail (200), blocked from another teacher's detail (403)
    teacher_headers = get_auth_headers(teacher_user.username)
    own_res = client.get(
        f"/teachers/{t1.id}/payroll/detail?start_date={start.isoformat()}&end_date={end.isoformat()}",
        headers=teacher_headers,
    )
    assert own_res.status_code == 200
    other_res = client.get(
        f"/teachers/{t2.id}/payroll/detail?start_date={start.isoformat()}&end_date={end.isoformat()}",
        headers=teacher_headers,
    )
    assert other_res.status_code == 403
