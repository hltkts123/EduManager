"""Regression tests for Module 4 Phase 4A: Core Financial Integrity, Ledger, Decimal, Intents & Migration."""

from __future__ import annotations

from datetime import date, datetime
import uuid

from alembic import command as alembic_command
from alembic.config import Config
import sqlalchemy as sa

from app.models.class_ import Class_
from app.models.student import Student, StudentClass
from app.models.tuition import TuitionInvoice, TuitionPayment, TuitionPaymentIntent, TuitionReminder
from app.services.migrations import resolve_alembic_paths, run_alembic_upgrade
from app.utils.time import utc_now
from tests.helpers import get_auth_headers


def _seed_finance_fixture(db_session):
    tag = uuid.uuid4().hex[:6]
    cls = Class_(
        code=f"LH_M4_{tag}",
        name=f"Lớp M4 {tag}",
        fee_type="monthly",
        default_fee=1000000,
        status="active",
    )
    st1 = Student(code=f"HS_M4A_{tag}", full_name=f"Nguyễn Văn An {tag}", status="active")
    st2 = Student(code=f"HS_M4B_{tag}", full_name=f"Trần Thị Bình {tag}", status="active")
    db_session.add_all([cls, st1, st2])
    db_session.flush()
    db_session.add_all([
        StudentClass(student_id=st1.id, class_id=cls.id, status="active"),
        StudentClass(student_id=st2.id, class_id=cls.id, status="active"),
    ])
    db_session.commit()
    return cls, st1, st2


def test_migration_e4f5a6b7c8d9_backfill_and_unique_external_ref(tmp_path):
    """Verify e4f5a6b7c8d9 backfills NULL discount/surcharge, disambiguates duplicate refs without deleting money, and downgrades cleanly."""
    db_file = tmp_path / "m4_migration.db"
    db_url = f"sqlite:///{db_file.as_posix()}"

    ini_path, script_location = resolve_alembic_paths()
    cfg = Config(str(ini_path))
    cfg.set_main_option("script_location", str(script_location))
    cfg.set_main_option("sqlalchemy.url", db_url)

    engine = sa.create_engine(db_url)
    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        alembic_command.upgrade(cfg, "d3e4f5a6b7c8")
        now_str = utc_now().isoformat(sep=" ")
        conn.execute(
            sa.text(
                "INSERT INTO students (id, code, full_name, status, created_at, updated_at) "
                "VALUES (1, 'HS1', 'Test HS', 'active', :now, :now)"
            ),
            {"now": now_str},
        )
        conn.execute(
            sa.text(
                "INSERT INTO classes (id, code, name, status, fee_type, default_fee, created_at, updated_at) "
                "VALUES (1, 'LH1', 'Test Lop', 'active', 'monthly', 500000, :now, :now)"
            ),
            {"now": now_str},
        )
        conn.execute(
            sa.text(
                "INSERT INTO tuition_invoices "
                "(id, student_id, class_id, period, base_amount, discount, surcharge, total_due, total_paid, remaining, status, created_at, updated_at) "
                "VALUES (1, 1, 1, '2026-05', 500000, NULL, NULL, 500000, 200000, 300000, 'partial', :now, :now)"
            ),
            {"now": now_str},
        )
        conn.execute(
            sa.text(
                "INSERT INTO tuition_payments "
                "(id, invoice_id, student_id, amount, payment_date, method, external_reference, reconciliation_status, created_at, updated_at) "
                "VALUES "
                "(1, 1, 1, 100000, :now, 'transfer', 'BANK-DUP-001', 'reconciled', :now, :now), "
                "(2, 1, 1, 100000, :now, 'transfer', 'BANK-DUP-001', 'reconciled', :now, :now)"
            ),
            {"now": now_str},
        )

    run_alembic_upgrade(engine)

    with engine.connect() as conn:
        inv_row = conn.execute(sa.text("SELECT discount, surcharge FROM tuition_invoices WHERE id = 1")).fetchone()
        assert inv_row is not None
        assert float(inv_row[0]) == 0.0
        assert float(inv_row[1]) == 0.0

        pay_rows = conn.execute(
            sa.text("SELECT id, external_reference, deleted_at FROM tuition_payments ORDER BY id ASC")
        ).fetchall()
        assert len(pay_rows) == 2
        assert all(r[2] is None for r in pay_rows)
        assert pay_rows[0][1] == "BANK-DUP-001-dup-1"
        assert pay_rows[1][1] == "BANK-DUP-001"

        inspector = sa.inspect(conn)
        idx_names = {idx["name"] for idx in inspector.get_indexes("tuition_payments")}
        assert "uq_active_tuition_payment_external_ref" in idx_names

    # Downgrade cleanly back to d3e4f5a6b7c8
    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        alembic_command.downgrade(cfg, "d3e4f5a6b7c8")
        inspector = sa.inspect(conn)
        idx_names = {idx["name"] for idx in inspector.get_indexes("tuition_payments")}
        assert "uq_active_tuition_payment_external_ref" not in idx_names
    engine.dispose()


def test_p0_1_delete_invoice_blocked_when_active_payments_exist_and_cascades_unpaid(client, db_session):
    """P0-1: Cannot delete an invoice with active payments (HTTP 409); deleting unpaid invoice cascades intents/reminders."""
    headers = get_auth_headers("admin")
    cls, st1, _ = _seed_finance_fixture(db_session)

    create_res = client.post(
        "/tuition/invoices",
        json={"student_id": st1.id, "class_id": cls.id, "period": "2026-06", "base_amount": 1000000},
        headers=headers,
    )
    assert create_res.status_code == 200
    inv_id = create_res.json()["id"]

    # Record a partial payment
    pay_res = client.post(
        "/tuition/payments",
        json={"invoice_id": inv_id, "student_id": st1.id, "amount": 400000, "method": "transfer"},
        headers=headers,
    )
    assert pay_res.status_code == 200
    pay_id = pay_res.json()["id"]
    assert pay_res.json()["student_name"] == st1.full_name
    assert pay_res.json()["class_name"] == cls.name

    # Deleting invoice while active payment exists must fail with 409
    del_blocked = client.delete(f"/tuition/invoices/{inv_id}", headers=headers)
    assert del_blocked.status_code == 409

    # Create a payment intent & reminder on this invoice, then void the payment
    intent_res = client.post(
        "/tuition/payment-intents",
        json={"invoice_id": inv_id, "amount": 600000, "provider": "bank_transfer"},
        headers=headers,
    )
    assert intent_res.status_code == 200
    token = intent_res.json()["token"]

    rem = TuitionReminder(
        invoice_id=inv_id,
        student_id=st1.id,
        reminder_type="upcoming",
        channel="in_app",
        scheduled_for=date(2026, 6, 25),
        subject="Nhắc học phí",
        message="Vui lòng đóng học phí",
        dedupe_key=f"test-rem-{uuid.uuid4().hex[:8]}",
    )
    db_session.add(rem)
    db_session.commit()

    # Void the payment first -> now invoice delete succeeds and cascades intent + reminder
    assert client.delete(f"/tuition/payments/{pay_id}", headers=headers).status_code == 200
    assert client.delete(f"/tuition/invoices/{inv_id}", headers=headers).status_code == 200

    # Payment intent for deleted invoice is no longer active
    assert client.get(f"/tuition/payment-intents/{token}", headers=headers).status_code == 404
    db_session.refresh(rem)
    assert rem.deleted_at is not None


def test_p0_2_invoice_validation_negative_discount_and_zero_due_status(client, db_session):
    """P0-2: Reject negative discount/surcharge or discount > base+surcharge; 0-due invoice starts as 'paid'."""
    headers = get_auth_headers("admin")
    cls, st1, _ = _seed_finance_fixture(db_session)

    # Negative discount rejected (422)
    res_neg = client.post(
        "/tuition/invoices",
        json={"student_id": st1.id, "class_id": cls.id, "period": "2026-07", "base_amount": 500000, "discount": -100000},
        headers=headers,
    )
    assert res_neg.status_code == 422

    # Discount > base + surcharge rejected (422)
    res_over = client.post(
        "/tuition/invoices",
        json={"student_id": st1.id, "class_id": cls.id, "period": "2026-07", "base_amount": 500000, "discount": 600000},
        headers=headers,
    )
    assert res_over.status_code == 422

    # Full 100% discount => total_due == 0 => status == 'paid', custom due_date honored
    res_zero = client.post(
        "/tuition/invoices",
        json={
            "student_id": st1.id,
            "class_id": cls.id,
            "period": "2026-07",
            "base_amount": 500000,
            "discount": 500000,
            "due_date": "2026-07-15",
        },
        headers=headers,
    )
    assert res_zero.status_code == 200
    body = res_zero.json()
    assert body["total_due"] == 0.0
    assert body["remaining"] == 0.0
    assert body["status"] == "paid"
    assert body["due_date"] == "2026-07-15"

    # PATCH /tuition/invoices/{id} adjusts discount & updates status cleanly
    patch_res = client.patch(
        f"/tuition/invoices/{body['id']}",
        json={"discount": 100000, "surcharge": 50000, "notes": "Điều chỉnh học bổng"},
        headers=headers,
    )
    assert patch_res.status_code == 200
    patched = patch_res.json()
    assert patched["total_due"] == 450000.0
    assert patched["remaining"] == 450000.0
    assert patched["status"] == "unpaid"
    assert patched["notes"] == "Điều chỉnh học bổng"


def test_p0_3_restore_period_does_not_resurrect_previously_voided_payments(client, db_session):
    """P0-3: Archiving and restoring a period restores only payments archived with the invoice, never previously voided payments."""
    headers = get_auth_headers("admin")
    cls, st1, _ = _seed_finance_fixture(db_session)

    inv_res = client.post(
        "/tuition/invoices",
        json={"student_id": st1.id, "class_id": cls.id, "period": "2026-08", "base_amount": 1000000},
        headers=headers,
    )
    inv_id = inv_res.json()["id"]

    # Create two payments, then explicitly void the first one BEFORE archiving
    p1 = client.post(
        "/tuition/payments",
        json={"invoice_id": inv_id, "student_id": st1.id, "amount": 300000, "method": "cash"},
        headers=headers,
    ).json()
    p2 = client.post(
        "/tuition/payments",
        json={"invoice_id": inv_id, "student_id": st1.id, "amount": 400000, "method": "transfer"},
        headers=headers,
    ).json()
    assert client.delete(f"/tuition/payments/{p1['id']}", headers=headers).status_code == 200

    # Archive period 2026-08
    arch_res = client.post(
        "/tuition/period-data/archive",
        json={
            "period": "2026-08",
            "include_tuition": True,
            "include_attendance": False,
            "confirm": True,
            "confirmation": "LƯU TRỮ KỲ HỌC",
        },
        headers=headers,
    )
    assert arch_res.status_code == 200
    assert arch_res.json()["archived"]["invoices"] == 1
    assert arch_res.json()["archived"]["payments"] == 1

    # Restore period 2026-08
    rest_res = client.post(
        "/tuition/period-data/restore",
        json={
            "period": "2026-08",
            "include_tuition": True,
            "include_attendance": False,
            "confirm": True,
        },
        headers=headers,
    )
    assert rest_res.status_code == 200
    rest_body = rest_res.json()
    assert rest_body["restored"]["invoices"] == 1
    assert rest_body["restored"]["payments"] == 1
    assert rest_body["skipped"]["payments"] == 1

    # Verify p1 stayed deleted, p2 is restored, and invoice totals match 400,000 paid / 600,000 remaining
    db_session.expire_all()
    p1_db = db_session.get(TuitionPayment, p1["id"])
    p2_db = db_session.get(TuitionPayment, p2["id"])
    inv_db = db_session.get(TuitionInvoice, inv_id)
    assert p1_db.deleted_at is not None
    assert p2_db.deleted_at is None
    assert float(inv_db.total_paid) == 400000.0
    assert float(inv_db.remaining) == 600000.0
    assert inv_db.status == "partial"


def test_p0_5_students_summary_handles_null_discount_surcharge_and_withdrawn_class_invoice(client, db_session):
    """P0-5 & P1-10.5: Summary endpoint handles NULL discount/surcharge without HTTP 500 and keeps withdrawn student with active class invoice."""
    headers = get_auth_headers("admin")
    cls, st1, _ = _seed_finance_fixture(db_session)

    # Mark student inactive in class, but insert a legacy invoice with NULL discount & surcharge
    db_session.query(StudentClass).filter(
        StudentClass.student_id == st1.id, StudentClass.class_id == cls.id
    ).update({StudentClass.status: "inactive"})
    legacy_inv = TuitionInvoice(
        student_id=st1.id,
        class_id=cls.id,
        period="2026-09",
        base_amount=800000,
        discount=None,
        surcharge=None,
        total_due=800000,
        total_paid=0,
        remaining=800000,
        status="unpaid",
    )
    db_session.add(legacy_inv)
    db_session.commit()

    res = client.get(
        f"/tuition/students/summary?period=2026-09&class_id={cls.id}",
        headers=headers,
    )
    assert res.status_code == 200
    rows = res.json()
    matched = [r for r in rows if r["student_id"] == st1.id]
    assert len(matched) == 1
    assert matched[0]["invoices"][0]["discount"] == 0.0
    assert matched[0]["invoices"][0]["surcharge"] == 0.0
    assert matched[0]["total_remaining"] == 800000.0


def test_p1_4_and_p1_5_voided_intent_payment_and_vn_timezone_receipt(client, db_session):
    """P1-4 & P1-5: Deleting an intent's payment voids the intent (no stale replay), and receipt prints VN UTC+7 timestamp."""
    headers = get_auth_headers("admin")
    cls, st1, _ = _seed_finance_fixture(db_session)

    inv_id = client.post(
        "/tuition/invoices",
        json={"student_id": st1.id, "class_id": cls.id, "period": "2026-10", "base_amount": 500000},
        headers=headers,
    ).json()["id"]

    intent = client.post(
        "/tuition/payment-intents",
        json={"invoice_id": inv_id, "amount": 500000, "provider": "vietqr"},
        headers=headers,
    ).json()
    token = intent["token"]

    paid_res = client.post(
        f"/tuition/payment-intents/{token}/mark-paid",
        json={"external_reference": f"VQR-{uuid.uuid4().hex[:8]}", "confirmed_amount": 500000},
        headers=headers,
    )
    assert paid_res.status_code == 200
    payment_id = paid_res.json()["id"]

    # Set payment_date to 2026-10-15 18:30:00 UTC -> 2026-10-16 01:30 VN (UTC+7)
    pay_db = db_session.get(TuitionPayment, payment_id)
    pay_db.payment_date = datetime(2026, 10, 15, 18, 30, 0)
    db_session.commit()

    html_res = client.get(f"/tuition/payments/{payment_id}/receipt/html", headers=headers)
    assert html_res.status_code == 200
    assert "16/10/2026 01:30" in html_res.text

    # Now void the payment -> intent must become 'voided', and replaying mark-paid must fail (400)
    assert client.delete(f"/tuition/payments/{payment_id}", headers=headers).status_code == 200
    intent_check = client.get(f"/tuition/payment-intents/{token}", headers=headers)
    assert intent_check.status_code == 200
    assert intent_check.json()["status"] == "voided"

    replay_res = client.post(
        f"/tuition/payment-intents/{token}/mark-paid",
        json={"external_reference": f"VQR-NEW-{uuid.uuid4().hex[:6]}"},
        headers=headers,
    )
    assert replay_res.status_code == 400


def test_consolidated_payment_scoped_to_selected_period(client, db_session):
    """Consolidated payment with `period` must only allocate to that period's invoices, not older unpaid periods."""
    headers = get_auth_headers("admin")
    cls, st1, _ = _seed_finance_fixture(db_session)

    inv_nov_res = client.post(
        "/tuition/invoices",
        json={"student_id": st1.id, "class_id": cls.id, "period": "2026-11", "base_amount": 480000},
        headers=headers,
    )
    assert inv_nov_res.status_code == 200
    inv_nov_id = inv_nov_res.json()["id"]

    inv_dec_res = client.post(
        "/tuition/invoices",
        json={"student_id": st1.id, "class_id": cls.id, "period": "2026-12", "base_amount": 120000},
        headers=headers,
    )
    assert inv_dec_res.status_code == 200
    inv_dec_id = inv_dec_res.json()["id"]

    pay_res = client.post(
        "/tuition/payments/consolidated",
        json={
            "student_id": st1.id,
            "amount": 120000,
            "method": "transfer",
            "period": "2026-12",
        },
        headers=headers,
    )
    assert pay_res.status_code == 200
    details = pay_res.json()["details"]
    assert len(details) == 1
    assert details[0]["invoice_id"] == inv_dec_id
    assert details[0]["period"] == "2026-12"
    assert details[0]["paid_amount"] == 120000.0

    inv_nov = db_session.get(TuitionInvoice, inv_nov_id)
    inv_dec = db_session.get(TuitionInvoice, inv_dec_id)
    db_session.refresh(inv_nov)
    db_session.refresh(inv_dec)
    assert inv_dec.status == "paid"
    assert float(inv_dec.remaining) == 0.0
    assert inv_nov.status == "unpaid"
    assert float(inv_nov.remaining) == 480000.0


def test_bulk_payment_scoped_to_period_and_skips_paid(client, db_session):
    """POST /tuition/payments/bulk pays all unpaid invoices for given students in selected period only."""
    headers = get_auth_headers("admin")
    cls, st1, st2 = _seed_finance_fixture(db_session)

    inv1_nov = client.post(
        "/tuition/invoices",
        json={"student_id": st1.id, "class_id": cls.id, "period": "2026-11", "base_amount": 480000},
        headers=headers,
    ).json()["id"]
    inv1_dec = client.post(
        "/tuition/invoices",
        json={"student_id": st1.id, "class_id": cls.id, "period": "2026-12", "base_amount": 120000},
        headers=headers,
    ).json()["id"]
    inv2_dec = client.post(
        "/tuition/invoices",
        json={"student_id": st2.id, "class_id": cls.id, "period": "2026-12", "base_amount": 250000},
        headers=headers,
    ).json()["id"]

    res = client.post(
        "/tuition/payments/bulk",
        json={"student_ids": [st1.id, st2.id], "period": "2026-12", "method": "transfer"},
        headers=headers,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["period"] == "2026-12"
    assert body["paid_students_count"] == 2
    assert body["payments_count"] == 2
    assert body["total_amount"] == 370000.0
    assert body["skipped_count"] == 0

    for inv_id, exp_status, exp_rem in [
        (inv1_nov, "unpaid", 480000.0),
        (inv1_dec, "paid", 0.0),
        (inv2_dec, "paid", 0.0),
    ]:
        inv = db_session.get(TuitionInvoice, inv_id)
        db_session.refresh(inv)
        assert inv.status == exp_status
        assert float(inv.remaining) == exp_rem

    # Repeating bulk pay for the same period must reject with 400 (nothing left unpaid)
    retry_res = client.post(
        "/tuition/payments/bulk",
        json={"student_ids": [st1.id, st2.id], "period": "2026-12", "method": "transfer"},
        headers=headers,
    )
    assert retry_res.status_code == 400


def test_bulk_void_payments_scoped_to_period_and_recalculates_debt(client, db_session):
    """POST /tuition/payments/bulk-void reverses active payments in selected period only and preserves older periods."""
    headers = get_auth_headers("admin")
    cls, st1, st2 = _seed_finance_fixture(db_session)

    inv1_nov = client.post(
        "/tuition/invoices",
        json={"student_id": st1.id, "class_id": cls.id, "period": "2026-11", "base_amount": 480000},
        headers=headers,
    ).json()["id"]
    inv1_dec = client.post(
        "/tuition/invoices",
        json={"student_id": st1.id, "class_id": cls.id, "period": "2026-12", "base_amount": 120000},
        headers=headers,
    ).json()["id"]
    inv2_dec = client.post(
        "/tuition/invoices",
        json={"student_id": st2.id, "class_id": cls.id, "period": "2026-12", "base_amount": 250000},
        headers=headers,
    ).json()["id"]

    # Pay 2026-11 for st1 and 2026-12 for both st1 & st2
    assert client.post(
        "/tuition/payments/bulk",
        json={"student_ids": [st1.id], "period": "2026-11", "method": "transfer"},
        headers=headers,
    ).status_code == 200
    assert client.post(
        "/tuition/payments/bulk",
        json={"student_ids": [st1.id, st2.id], "period": "2026-12", "method": "transfer"},
        headers=headers,
    ).status_code == 200

    # Void 2026-12 only
    void_res = client.post(
        "/tuition/payments/bulk-void",
        json={"student_ids": [st1.id, st2.id], "period": "2026-12", "reason": "Thu nhầm tháng 12"},
        headers=headers,
    )
    assert void_res.status_code == 200
    body = void_res.json()
    assert body["period"] == "2026-12"
    assert body["voided_students_count"] == 2
    assert body["voided_payments_count"] == 2
    assert body["total_amount"] == 370000.0
    assert body["skipped_count"] == 0

    for inv_id, exp_status, exp_paid, exp_rem in [
        (inv1_nov, "paid", 480000.0, 0.0),
        (inv1_dec, "unpaid", 0.0, 120000.0),
        (inv2_dec, "unpaid", 0.0, 250000.0),
    ]:
        inv = db_session.get(TuitionInvoice, inv_id)
        db_session.refresh(inv)
        assert inv.status == exp_status
        assert float(inv.total_paid) == exp_paid
        assert float(inv.remaining) == exp_rem

    # Repeating bulk-void for 2026-12 must return 400
    retry_void = client.post(
        "/tuition/payments/bulk-void",
        json={"student_ids": [st1.id, st2.id], "period": "2026-12"},
        headers=headers,
    )
    assert retry_void.status_code == 400



