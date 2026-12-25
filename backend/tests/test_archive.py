import unittest
from datetime import date, timedelta, datetime
from app.main import app
from app.database import engine, Base, SessionLocal
from app.models.user import User
from app.models.class_ import Class_
from app.models.student import Student, StudentClass
from app.models.lesson import Lesson
from app.models.audit import AuditLog
from fastapi.testclient import TestClient

client = TestClient(app)

class TestClassArchive(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        Base.metadata.create_all(bind=engine)
        db = SessionLocal()
        
        # Users
        cls.admin_user = db.query(User).filter(User.username == "admin_archive").first()
        if not cls.admin_user:
            cls.admin_user = User(username="admin_archive", email="admin_arc@test.com", password_hash="hash", full_name="Admin Arc", role="admin", is_active=True)
            db.add(cls.admin_user)
        
        cls.teacher_user = db.query(User).filter(User.username == "teacher_archive").first()
        if not cls.teacher_user:
            cls.teacher_user = User(username="teacher_archive", email="teacher_arc@test.com", password_hash="hash", full_name="Teacher Arc", role="teacher", is_active=True)
            db.add(cls.teacher_user)
            
        cls.accountant_user = db.query(User).filter(User.username == "accountant_archive").first()
        if not cls.accountant_user:
            cls.accountant_user = User(username="accountant_archive", email="accountant_arc@test.com", password_hash="hash", full_name="Accountant Arc", role="accountant", is_active=True)
            db.add(cls.accountant_user)

        cls.staff_user = db.query(User).filter(User.username == "staff_archive").first()
        if not cls.staff_user:
            cls.staff_user = User(username="staff_archive", email="staff_arc@test.com", password_hash="hash", full_name="Staff Arc", role="staff", is_active=True)
            db.add(cls.staff_user)

        db.commit()
        db.refresh(cls.admin_user)
        db.refresh(cls.teacher_user)
        db.refresh(cls.accountant_user)
        db.refresh(cls.staff_user)
        db.close()

    @classmethod
    def tearDownClass(cls):
        db = SessionLocal()
        users = db.query(User).filter(User.username.in_(["admin_archive", "teacher_archive", "accountant_archive", "staff_archive"])).all()
        user_ids = [u.id for u in users]
        db.query(AuditLog).filter(AuditLog.user_id.in_(user_ids)).delete(synchronize_session=False)
        db.query(User).filter(User.id.in_(user_ids)).delete(synchronize_session=False)
        db.commit()
        db.close()

    def setUp(self):
        self.db = SessionLocal()
        # Create a class to archive
        self.c1 = Class_(code=f"ARC_{self._testMethodName}_1", name="Archive 1", status="active")
        self.c2 = Class_(code=f"ARC_{self._testMethodName}_2", name="Archive 2", status="active")
        self.db.add_all([self.c1, self.c2])
        self.db.commit()
        self.db.refresh(self.c1)
        self.db.refresh(self.c2)

        # Add a student to c1
        self.s1 = Student(code=f"ST_{self._testMethodName}", full_name="Test Arc Student")
        self.db.add(self.s1)
        self.db.commit()
        self.db.refresh(self.s1)

        self.sc = StudentClass(student_id=self.s1.id, class_id=self.c1.id, status="active")
        self.db.add(self.sc)
        
        # Add future lesson
        today = date.today()
        self.l_future = Lesson(class_id=self.c1.id, date=today + timedelta(days=2), start_time=datetime.time(datetime.now()), end_time=datetime.time(datetime.now()), status="scheduled")
        # Add past lesson
        self.l_past = Lesson(class_id=self.c1.id, date=today - timedelta(days=2), start_time=datetime.time(datetime.now()), end_time=datetime.time(datetime.now()), status="completed")
        self.db.add_all([self.l_future, self.l_past])
        self.db.commit()
        
    def tearDown(self):
        self.db.query(Lesson).filter(Lesson.class_id.in_([self.c1.id, self.c2.id])).delete(synchronize_session=False)
        self.db.query(StudentClass).filter(StudentClass.class_id.in_([self.c1.id, self.c2.id])).delete(synchronize_session=False)
        self.db.query(Student).filter(Student.id == self.s1.id).delete(synchronize_session=False)
        self.db.query(Class_).filter(Class_.id.in_([self.c1.id, self.c2.id])).delete(synchronize_session=False)
        self.db.commit()
        self.db.close()

    def get_headers(self, user):
        from app.middleware.auth import create_access_token
        token = create_access_token(data={"sub": user.username})
        return {"Authorization": f"Bearer {token}"}

    def test_preview_archive(self):
        headers = self.get_headers(self.admin_user)
        res = client.post("/classes/bulk-archive/preview", json={"class_ids": [self.c1.id, self.c2.id]}, headers=headers)
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["selected_classes"], 2)
        self.assertEqual(data["affected_memberships"], 1)
        self.assertEqual(data["affected_future_lessons"], 1)

    def test_admin_can_bulk_archive(self):
        headers = self.get_headers(self.admin_user)
        res = client.post("/classes/bulk-archive", json={"class_ids": [self.c1.id, self.c2.id]}, headers=headers)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["archived_count"], 2)

        # Verify database changes
        self.db.refresh(self.c1)
        self.db.refresh(self.c2)
        self.assertEqual(self.c1.status, "archived")
        self.assertEqual(self.c2.status, "archived")
        
        self.db.refresh(self.sc)
        self.assertEqual(self.sc.status, "completed")
        self.assertIsNotNone(self.sc.left_at)

        self.db.refresh(self.l_future)
        self.assertEqual(self.l_future.status, "cancelled")

        self.db.refresh(self.l_past)
        self.assertEqual(self.l_past.status, "completed") # unchanged

        # Verify audit log
        log = self.db.query(AuditLog).filter(AuditLog.action == "class.bulk_archive").order_by(AuditLog.id.desc()).first()
        self.assertIsNotNone(log)
        self.assertIn(str(self.c1.id), log.metadata_json)

    def test_non_admin_denied_bulk_archive(self):
        for u in [self.teacher_user, self.accountant_user, self.staff_user]:
            headers = self.get_headers(u)
            res = client.post("/classes/bulk-archive", json={"class_ids": [self.c1.id]}, headers=headers)
            self.assertEqual(res.status_code, 403)
            res2 = client.post("/classes/bulk-archive/preview", json={"class_ids": [self.c1.id]}, headers=headers)
            self.assertEqual(res2.status_code, 403)
        
        self.db.refresh(self.c1)
        self.assertEqual(self.c1.status, "active")
        
    def test_unauthenticated_denied(self):
        res = client.post("/classes/bulk-archive", json={"class_ids": [self.c1.id]})
        self.assertEqual(res.status_code, 401)
        res2 = client.post("/classes/bulk-archive/preview", json={"class_ids": [self.c1.id]})
        self.assertEqual(res2.status_code, 401)

    def test_mixed_invalid_atomic_fail(self):
        headers = self.get_headers(self.admin_user)
        res = client.post("/classes/bulk-archive", json={"class_ids": [self.c1.id, 999999]}, headers=headers)
        self.assertEqual(res.status_code, 400)
        self.db.refresh(self.c1)
        self.assertEqual(self.c1.status, "active") # Must not be archived
        
    def test_mixed_active_and_archived_atomic_fail(self):
        headers = self.get_headers(self.admin_user)
        # c2 will be archived
        client.post("/classes/bulk-archive", json={"class_ids": [self.c2.id]}, headers=headers)
        
        # Now mix c1 (active) and c2 (archived)
        res = client.post("/classes/bulk-archive", json={"class_ids": [self.c1.id, self.c2.id]}, headers=headers)
        self.assertEqual(res.status_code, 400)
        self.db.refresh(self.c1)
        self.assertEqual(self.c1.status, "active") # c1 must not be archived

    def test_idempotent_archive(self):
        # Capture initial state
        headers = self.get_headers(self.admin_user)
        res1 = client.post("/classes/bulk-archive", json={"class_ids": [self.c1.id]}, headers=headers)
        self.assertEqual(res1.status_code, 200)

        # Count audits before second request
        audit_count_before = self.db.query(AuditLog).filter(AuditLog.action == 'class.bulk_archive').count()

        # Archive again
        res2 = client.post("/classes/bulk-archive", json={"class_ids": [self.c1.id]}, headers=headers)
        self.assertEqual(res2.status_code, 200)
        self.assertEqual(res2.json()["archived_count"], 0)
        self.assertEqual(res2.json()["already_archived_count"], 1)

        # Check audit log count didn't increase
        audit_count_after = self.db.query(AuditLog).filter(AuditLog.action == 'class.bulk_archive').count()
        self.assertEqual(audit_count_after, audit_count_before)

    def test_rollback_on_failure(self):
        # We will mock the database commit to fail
        import unittest.mock as mock
        headers = self.get_headers(self.admin_user)
        with mock.patch("sqlalchemy.orm.session.Session.commit", side_effect=Exception("DB Error")):
            res = client.post("/classes/bulk-archive", json={"class_ids": [self.c1.id]}, headers=headers)
            self.assertEqual(res.status_code, 500)
            self.assertIn("đã hoàn tác", res.json()["detail"])
            
        self.db.refresh(self.c1)
        self.assertEqual(self.c1.status, "active")
