"""Regression tests for Module 4 Phase 4B: Calculator Cutoff/Paid Protection, Payroll Attribution, Reports/Dashboard & RBAC."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
import json
import uuid

from app.middleware.auth import get_password_hash
from app.models.attendance import Attendance
from app.models.class_ import Class_, ClassTeacher
from app.models.lesson import Lesson
from app.models.student import Student, StudentClass
from app.models.teacher import Teacher
from app.models.tuition import TuitionInvoice, TuitionPayment
from app.models.user import User
from app.utils.time import VN_TZ, utc_now, vn_today
from tests.helpers import get_auth_headers


def test_p0_4_and_p1_7_paid_cutoff_invoice_preserves_proj_ids_for_next_month_deduction(client, db_session):
    """P0-4 & P1-7: Excused absence after cutoff on a PAID invoice keeps proj_ids intact and deducts on next month at prior month's rate."""
    headers = get_auth_headers("admin")
    tag = uuid.uuid4().hex[:6]

    cls = Class_(
        code=f"LH_CUT_{tag}",
        name=f"Lớp Cutoff {tag}",
        fee_type="per_session",
        default_fee=200000,
        status="active",
    )
    st = Student(code=f"HS_CUT_{tag}", full_name=f"Học sinh Cutoff {tag}", status="active")
    db_session.add_all([cls, st])
    db_session.flush()
    db_session.add(StudentClass(student_id=st.id, class_id=cls.id, status="active"))

    # Month 2026-03: 1 actual lesson before day 15, 1 projected lesson on day 25, 1 rescheduled lesson on day 26 (must be ignored!)
    l_actual = Lesson(class_id=cls.id, date=date(2026, 3, 10), start_time=time(18, 0), end_time=time(19, 30), status="completed")
    l_proj = Lesson(class_id=cls.id, date=date(2026, 3, 25), start_time=time(18, 0), end_time=time(19, 30), status="scheduled")
    l_resched = Lesson(class_id=cls.id, date=date(2026, 3, 26), start_time=time(18, 0), end_time=time(19, 30), status="rescheduled")
    # Month 2026-04: 1 actual lesson on day 5
    l_apr = Lesson(class_id=cls.id, date=date(2026, 4, 5), start_time=time(18, 0), end_time=time(19, 30), status="completed")
    db_session.add_all([l_actual, l_proj, l_resched, l_apr])
    db_session.flush()

    db_session.add_all([
        Attendance(lesson_id=l_actual.id, student_id=st.id, status="present"),
        Attendance(lesson_id=l_apr.id, student_id=st.id, status="present"),
    ])
    db_session.commit()

    # Step 1: Create cutoff invoice for 2026-03 with cutoff_day=15, rate=200,000 -> 1 actual + 1 projected (rescheduled excluded!) = 400,000
    mar_res = client.post(
        "/tuition/invoices",
        json={
            "student_id": st.id,
            "class_id": cls.id,
            "period": "2026-03",
            "base_amount": 200000,
            "cutoff_day": 15,
        },
        headers=headers,
    )
    assert mar_res.status_code == 200, mar_res.text
    mar_inv = mar_res.json()
    assert mar_inv["total_due"] == 400000.0
    assert f"proj_ids={l_proj.id}" in (mar_inv["notes"] or "")
    assert str(l_resched.id) not in (mar_inv["notes"] or "")

    # Step 2: Parent pays 400,000 -> status becomes 'paid'
    pay_res = client.post(
        "/tuition/payments",
        json={"invoice_id": mar_inv["id"], "student_id": st.id, "amount": 400000, "method": "transfer"},
        headers=headers,
    )
    assert pay_res.status_code == 200

    # Step 3: On March 25, student is marked 'excused' via attendance bulk endpoint (triggers sync_tuition_for_lesson)
    att_res = client.post(
        "/attendance/bulk",
        json={
            "lesson_id": l_proj.id,
            "records": [{"student_id": st.id, "status": "excused", "notes": "Ốm có phép"}],
        },
        headers=headers,
    )
    assert att_res.status_code == 200, att_res.text

    # Verify March paid invoice stayed frozen with proj_ids intact!
    db_session.expire_all()
    mar_db = db_session.get(TuitionInvoice, mar_inv["id"])
    assert float(mar_db.total_due) == 400000.0
    assert mar_db.status == "paid"
    assert f"proj_ids={l_proj.id}" in (mar_db.notes or "")

    # Step 4: Fee rises to 250,000 in April and cutoff_day changes to 20!
    # April invoice must STILL deduct March's day-25 excused lesson (using March's cutoff=15 and March's unit price 200,000!).
    apr_res = client.post(
        "/tuition/invoices",
        json={
            "student_id": st.id,
            "class_id": cls.id,
            "period": "2026-04",
            "base_amount": 250000,
            "cutoff_day": 20,
        },
        headers=headers,
    )
    assert apr_res.status_code == 200, apr_res.text
    apr_inv = apr_res.json()
    assert apr_inv["base_amount"] == 250000.0
    assert apr_inv["discount"] == 200000.0
    assert apr_inv["total_due"] == 50000.0


def test_p1_11_teacher_profile_payroll_parity_and_completed_lesson_teacher_protection(client, db_session):
    """P1-11: Teacher profile estimated_pay only counts completed lessons <= today; editing a completed lesson preserves historical teacher."""
    headers = get_auth_headers("admin")
    tag = uuid.uuid4().hex[:6]
    today = vn_today()
    month_start = today.replace(day=1)

    t_old = Teacher(code=f"GV_OLD_{tag}", full_name=f"GV Cũ {tag}", status="active", hourly_rate=200000)
    t_new = Teacher(code=f"GV_NEW_{tag}", full_name=f"GV Mới {tag}", status="active", hourly_rate=300000)
    cls = Class_(code=f"LH_PAY_{tag}", name=f"Lớp Lương {tag}", status="active", default_fee=100000)
    cls_deleted = Class_(code=f"LH_PAYDEL_{tag}", name=f"Lớp Đã Xóa {tag}", status="active", default_fee=100000, deleted_at=utc_now())
    db_session.add_all([t_old, t_new, cls, cls_deleted])
    db_session.flush()
    # Class is now assigned to t_new!
    db_session.add(ClassTeacher(class_id=cls.id, teacher_id=t_new.id))

    # 1 completed lesson taught by t_old (2 hours @ 200k = 400k), 1 rescheduled lesson (must NOT count), 1 lesson on soft-deleted class (must NOT count)
    l_done = Lesson(
        class_id=cls.id,
        teacher_id=t_old.id,
        date=month_start,
        start_time=time(8, 0),
        end_time=time(10, 0),
        status="completed",
        teacher_pay_rate=200000,
    )
    l_resched = Lesson(
        class_id=cls.id,
        teacher_id=t_old.id,
        date=month_start,
        start_time=time(10, 0),
        end_time=time(12, 0),
        status="rescheduled",
    )
    l_del_cls = Lesson(
        class_id=cls_deleted.id,
        teacher_id=t_old.id,
        date=month_start,
        start_time=time(14, 0),
        end_time=time(16, 0),
        status="completed",
        teacher_pay_rate=200000,
    )
    db_session.add_all([l_done, l_resched, l_del_cls])
    db_session.commit()

    # Check teacher profile estimated_pay == 400,000 (excludes rescheduled & soft-deleted class)
    prof_res = client.get(f"/teachers/{t_old.id}/profile", headers=headers)
    assert prof_res.status_code == 200, prof_res.text
    stats = prof_res.json()["monthly_teaching_stats"]
    assert stats["completed_count"] == 1
    assert stats["estimated_pay"] == 400000

    # Edit notes on completed lesson -> teacher_id must remain t_old (NOT overwritten to class's new teacher t_new!)
    upd_res = client.put(
        f"/lessons/{l_done.id}",
        json={"notes": "Cập nhật ghi chú sau buổi học"},
        headers=headers,
    )
    assert upd_res.status_code == 200, upd_res.text
    assert upd_res.json()["teacher_id"] == t_old.id


def test_p1_9_rbac_student_invoices_settings_and_teacher_salary_isolation(client, db_session):
    """P1-9: Accountant & linked parent can access /students/{id}/invoices; restricted admin blocked on PUT /settings/organization; staff cannot read teacher hourly_rate."""
    tag = uuid.uuid4().hex[:6]
    cls = Class_(code=f"LH_RBAC_{tag}", name=f"Lớp RBAC {tag}", status="active", default_fee=500000)
    st1 = Student(code=f"HS_RBAC1_{tag}", full_name=f"HS 1 {tag}", status="active")
    st2 = Student(code=f"HS_RBAC2_{tag}", full_name=f"HS 2 {tag}", status="active")
    tch = Teacher(code=f"GV_RBAC_{tag}", full_name=f"GV RBAC {tag}", status="active", hourly_rate=250000)
    db_session.add_all([cls, st1, st2, tch])
    db_session.flush()

    inv1 = TuitionInvoice(
        student_id=st1.id,
        class_id=cls.id,
        period="2026-11",
        base_amount=500000,
        discount=0,
        surcharge=0,
        total_due=500000,
        total_paid=0,
        remaining=500000,
        status="unpaid",
    )
    db_session.add(inv1)

    parent_u = User(
        username=f"parent_m4_{tag}",
        email=f"parent_m4_{tag}@test.com",
        full_name="Phụ huynh M4",
        role="parent",
        student_id=st1.id,
        is_active=True,
        password_hash=get_password_hash("testpass123"),
    )
    staff_fin_u = User(
        username=f"staff_fin_{tag}",
        email=f"staff_fin_{tag}@test.com",
        full_name="Nhân viên Tài chính",
        role="staff",
        is_active=True,
        password_hash=get_password_hash("testpass123"),
        permissions_json=json.dumps(["VIEW_DASHBOARD", "VIEW_ACADEMIC", "VIEW_FINANCIAL"]),
    )
    restricted_admin_u = User(
        username=f"admin_ro_{tag}",
        email=f"admin_ro_{tag}@test.com",
        full_name="Admin Chỉ xem",
        role="admin",
        is_active=True,
        password_hash=get_password_hash("testpass123"),
        permissions_json=json.dumps(["VIEW_DASHBOARD", "VIEW_SYSTEM"]),
    )
    db_session.add_all([parent_u, staff_fin_u, restricted_admin_u])
    db_session.commit()

    # 1. Default accountant (no VIEW_ACADEMIC) can read /students/{id}/invoices
    acc_res = client.get(f"/students/{st1.id}/invoices", headers=get_auth_headers("accountant_test"))
    assert acc_res.status_code == 200
    assert len(acc_res.json()) == 1

    # 2. Default parent (no VIEW_ACADEMIC/VIEW_FINANCIAL) can read own child's invoices, blocked on other child
    par_own = client.get(f"/students/{st1.id}/invoices", headers=get_auth_headers(parent_u.username))
    assert par_own.status_code == 200
    assert len(par_own.json()) == 1
    par_other = client.get(f"/students/{st2.id}/invoices", headers=get_auth_headers(parent_u.username))
    assert par_other.status_code == 403

    # 3. Staff cannot access /students/{id}/invoices or teacher hourly_rate/estimated_pay
    assert client.get(f"/students/{st1.id}/invoices", headers=get_auth_headers(staff_fin_u.username)).status_code == 403
    tch_res = client.get(f"/teachers/{tch.id}", headers=get_auth_headers(staff_fin_u.username))
    assert tch_res.status_code == 200
    assert tch_res.json()["hourly_rate"] is None

    # 4. Restricted admin (only VIEW_SYSTEM) blocked on PUT /settings/organization
    set_res = client.put(
        "/settings/organization",
        json={"center_name": "Trung tâm Test", "bank_account_number": "1234567890"},
        headers=get_auth_headers(restricted_admin_u.username),
    )
    assert set_res.status_code == 403

    # 5. Invalid email / bank account rejected with 422
    bad_set = client.put(
        "/settings/organization",
        json={"center_name": "Trung tâm Test", "email": "not-an-email"},
        headers=get_auth_headers("admin"),
    )
    assert bad_set.status_code == 422


def test_p1_10_parent_overview_aggregates_all_invoices_and_finance_summary_cash_basis(client, db_session):
    """P1-10: Parent overview aggregates >24 invoices accurately; finance-summary excludes deleted Class_ and returns collected_cash_in_range."""
    tag = uuid.uuid4().hex[:6]
    cls_active = Class_(code=f"LH_ACT_{tag}", name=f"Lớp Active {tag}", status="active", default_fee=100000)
    cls_deleted = Class_(code=f"LH_DEL_{tag}", name=f"Lớp Deleted {tag}", status="active", default_fee=100000, deleted_at=utc_now())
    st = Student(code=f"HS_PAR_{tag}", full_name=f"HS Parent {tag}", status="active")
    db_session.add_all([cls_active, cls_deleted, st])
    db_session.flush()

    parent_u = User(
        username=f"parent_26_{tag}",
        email=f"parent_26_{tag}@test.com",
        full_name="Phụ huynh 26",
        role="parent",
        student_id=st.id,
        is_active=True,
        password_hash=get_password_hash("testpass123"),
    )
    db_session.add(parent_u)

    # Create 26 invoices of 100,000 each across 2024-01..2026-02
    invoices = []
    for idx in range(26):
        yr = 2024 + (idx // 12)
        mo = (idx % 12) + 1
        inv = TuitionInvoice(
            student_id=st.id,
            class_id=cls_active.id,
            period=f"{yr}-{mo:02d}",
            base_amount=100000,
            discount=0,
            surcharge=0,
            total_due=100000,
            total_paid=0,
            remaining=100000,
            due_date=date(yr, mo, 28),
            status="unpaid",
        )
        invoices.append(inv)
    # Plus 1 invoice belonging to a soft-deleted class (must be excluded from finance-summary & debts!)
    inv_del_cls = TuitionInvoice(
        student_id=st.id,
        class_id=cls_deleted.id,
        period="2026-02",
        base_amount=999000,
        discount=0,
        surcharge=0,
        total_due=999000,
        total_paid=0,
        remaining=999000,
        due_date=date(2026, 2, 28),
        status="unpaid",
    )
    db_session.add_all(invoices + [inv_del_cls])
    db_session.flush()

    # Add a cash payment collected on 2026-02-15 10:00 VN time against an older 2024 invoice
    vn_dt = datetime(2026, 2, 15, 10, 0, tzinfo=VN_TZ).astimezone(timezone.utc).replace(tzinfo=None)
    db_session.add(
        TuitionPayment(
            invoice_id=invoices[0].id,
            student_id=st.id,
            amount=100000,
            payment_date=vn_dt,
            method="cash",
        )
    )
    invoices[0].total_paid = 100000
    invoices[0].remaining = 0
    invoices[0].status = "paid"
    db_session.commit()

    # Parent overview: list capped at 24, but summary reflects ALL 26 active invoices (2,600,000 due, 2,500,000 remaining)
    ov_res = client.get("/dashboard/parent-overview", headers=get_auth_headers(parent_u.username))
    assert ov_res.status_code == 200, ov_res.text
    ov = ov_res.json()
    assert len(ov["tuition"]) == 24
    assert ov["summary"]["tuition_invoice_count"] == 26
    assert ov["summary"]["tuition_total_due"] == 2600000.0
    assert ov["summary"]["tuition_total_paid"] == 100000.0
    assert ov["summary"]["tuition_total_remaining"] == 2500000.0

    # Finance summary for 2026-02: excludes cls_deleted's 999,000 invoice AND reports collected_cash_in_range == 100,000
    fin_res = client.get(
        "/reports/finance-summary?start_date=2026-02-01&end_date=2026-02-28",
        headers=get_auth_headers("admin"),
    )
    assert fin_res.status_code == 200, fin_res.text
    fin = fin_res.json()
    assert fin["total_due"] == 100000.0
    assert fin["collected_cash_in_range"] == 100000.0

    # Debts must NOT include inv_del_cls
    debts_res = client.get("/tuition/debts", headers=get_auth_headers("admin"))
    assert debts_res.status_code == 200
    debt_ids = {row["id"] for row in debts_res.json()}
    assert inv_del_cls.id not in debt_ids
