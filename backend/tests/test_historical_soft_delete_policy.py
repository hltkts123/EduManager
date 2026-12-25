import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from app.main import app
from app.models.student import Student, StudentClass
from app.models.class_ import Class_
from app.models.lesson import Lesson, LessonStudent
from app.models.attendance import Attendance
from app.models.tuition import TuitionInvoice, TuitionPayment
from app.utils.time import utc_now
from datetime import date, time, datetime

@pytest.fixture
def test_db(db_session: Session):
    # This fixture uses the main db_session
    yield db_session

@pytest.fixture(autouse=True)
def bypass_auth():
    from app.middleware.auth import get_current_user
    from app.models.user import User
    app.dependency_overrides[get_current_user] = lambda: User(id=1, username="admin", role="admin")
    yield
    app.dependency_overrides.pop(get_current_user, None)

def test_unreferenced_disposable_student_can_hard_delete(client: TestClient, db_session: Session):
    # 1. Create student with soft deleted flag
    s = Student(code="HSD1", full_name="Disposable", status="active", deleted_at=utc_now())
    db_session.add(s)
    db_session.commit()
    
    # 2. Hard delete (simulating trash)
    resp = client.delete(f"/trash/permanent/students/{s.id}")
    assert resp.status_code == 200
    
    # 3. Verify
    assert db_session.query(Student).filter_by(id=s.id).first() is None

def test_student_with_lesson_student_cannot_hard_delete(client: TestClient, db_session: Session):
    c = Class_(code="C_HSD1", name="Class HSD1", status="active", default_fee=100)
    s = Student(code="HSD2", full_name="Has Lesson", status="active", deleted_at=utc_now())
    db_session.add_all([c, s])
    db_session.flush()
    
    l = Lesson(class_id=c.id, date=date.today(), start_time=time(8, 0), end_time=time(9, 0), status="scheduled")
    db_session.add(l)
    db_session.flush()
    
    ls = LessonStudent(lesson_id=l.id, student_id=s.id)
    db_session.add(ls)
    db_session.commit()
    
    resp = client.delete(f"/trash/permanent/students/{s.id}")
    assert resp.status_code == 400
    assert "có bản ghi LessonStudent" in resp.json()["detail"]
    
    # Verify transactional refusal (student still exists)
    assert db_session.query(Student).filter_by(id=s.id).first() is not None

def test_student_with_attendance_cannot_hard_delete(client: TestClient, db_session: Session):
    c = Class_(code="C_HSD2", name="Class HSD2", status="active", default_fee=100)
    s = Student(code="HSD3", full_name="Has Attendance", status="active", deleted_at=utc_now())
    db_session.add_all([c, s])
    db_session.flush()
    
    l = Lesson(class_id=c.id, date=date.today(), start_time=time(8, 0), end_time=time(9, 0), status="scheduled")
    db_session.add(l)
    db_session.flush()
    
    att = Attendance(lesson_id=l.id, student_id=s.id, status="present")
    db_session.add(att)
    db_session.commit()
    
    resp = client.delete(f"/trash/permanent/students/{s.id}")
    assert resp.status_code == 400
    assert "lịch sử điểm danh" in resp.json()["detail"]

def test_class_with_historical_lesson_cannot_hard_delete(client: TestClient, db_session: Session):
    c = Class_(code="C_HSD3", name="Class with Lesson", status="active", default_fee=100, deleted_at=utc_now())
    db_session.add(c)
    db_session.flush()
    
    l = Lesson(class_id=c.id, date=date.today(), start_time=time(8, 0), end_time=time(9, 0), status="scheduled")
    db_session.add(l)
    db_session.commit()
    
    resp = client.delete(f"/trash/permanent/classes/{c.id}")
    assert resp.status_code == 400
    assert "lịch sử buổi học" in resp.json()["detail"]
    assert db_session.query(Class_).filter_by(id=c.id).first() is not None

def test_class_with_student_history_cannot_hard_delete(client: TestClient, db_session: Session):
    c = Class_(code="C_HSD4", name="Class with Student", status="active", default_fee=100, deleted_at=utc_now())
    s = Student(code="HSD4", full_name="Some Student", status="active")
    db_session.add_all([c, s])
    db_session.flush()
    
    sc = StudentClass(student_id=s.id, class_id=c.id, status="withdrawn")
    db_session.add(sc)
    db_session.commit()
    
    resp = client.delete(f"/trash/permanent/classes/{c.id}")
    assert resp.status_code == 400
    assert "lịch sử học viên" in resp.json()["detail"]
    assert db_session.query(Class_).filter_by(id=c.id).first() is not None

def test_normal_soft_delete_and_restore_works(client: TestClient, db_session: Session):
    s = Student(code="HSD5", full_name="Soft Delete Me", status="active")
    db_session.add(s)
    db_session.commit()
    
    # Soft delete (via normal endpoint)
    resp = client.delete(f"/students/{s.id}")
    assert resp.status_code == 200
    
    db_session.expire_all()
    s_db = db_session.query(Student).filter_by(id=s.id).first()
    assert s_db.deleted_at is not None
    
    # Restore
    resp2 = client.post(f"/trash/restore/students/{s.id}")
    assert resp2.status_code == 200
    
    db_session.expire_all()
    s_db2 = db_session.query(Student).filter_by(id=s.id).first()
    assert s_db2.deleted_at is None

def test_student_with_student_class_cannot_hard_delete(client: TestClient, db_session: Session):
    c = Class_(code="C_HSD5", name="Class HSD5", status="active", default_fee=100)
    s = Student(code="HSD6", full_name="Has Enrollment", status="active", deleted_at=utc_now())
    db_session.add_all([c, s])
    db_session.flush()
    
    sc = StudentClass(student_id=s.id, class_id=c.id, status="active")
    db_session.add(sc)
    db_session.commit()
    
    resp = client.delete(f"/trash/permanent/students/{s.id}")
    assert resp.status_code == 400
    assert "StudentClass" in resp.json()["detail"]
    assert db_session.query(Student).filter_by(id=s.id).first() is not None

def test_student_with_tuition_cannot_hard_delete(client: TestClient, db_session: Session):
    c = Class_(code="C_HSD6", name="Class HSD6", status="active", default_fee=100)
    s = Student(code="HSD7", full_name="Has Tuition", status="active", deleted_at=utc_now())
    db_session.add_all([c, s])
    db_session.flush()
    
    inv = TuitionInvoice(student_id=s.id, class_id=c.id, period="2026-09", base_amount=100, total_due=100, remaining=100)
    db_session.add(inv)
    db_session.commit()
    
    resp = client.delete(f"/trash/permanent/students/{s.id}")
    assert resp.status_code == 400
    assert "học phí" in resp.json()["detail"]
