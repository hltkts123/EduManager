import unittest
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.student import Student, StudentClass
from app.models.class_ import Class_
from app.models.lesson import Lesson
from app.models.teacher import Teacher
from tests.helpers import get_auth_headers
from unittest.mock import patch
from sqlalchemy.orm import Session
from sqlalchemy.exc import SQLAlchemyError

class TestImportAtomicity(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.headers.update(get_auth_headers("admin"))
        cls.db = SessionLocal()

        # Create QA Class
        c = Class_(code="QA_CLS_IMP", name="QA Import Test Class", default_fee=600000)
        cls.db.add(c)
        cls.db.commit()
        cls.db.refresh(c)
        cls.class_id = c.id

    @classmethod
    def tearDownClass(cls):
        db = cls.db
        try:
            student_ids = [s.id for s in db.query(Student).filter(Student.full_name.like("QA_IMP_%")).all()]
            if student_ids:
                db.query(StudentClass).filter(StudentClass.student_id.in_(student_ids)).delete(synchronize_session=False)
                db.commit()

                db.query(Student).filter(Student.id.in_(student_ids)).delete(synchronize_session=False)
                db.commit()

            db.query(Teacher).filter(Teacher.full_name.like("QA_IMP_%")).delete(synchronize_session=False)
            db.commit()

            db.query(Lesson).filter(Lesson.notes.like("%QA_IMP_%")).delete(synchronize_session=False)
            db.commit()

            db.query(Class_).filter(Class_.id == cls.class_id).delete(synchronize_session=False)
            db.commit()
        finally:
            db.close()

    def test_01_valid_students_import_atomic_success(self):
        """CASE 1 - ALL VALID: Batch of valid students imported atomically."""
        res = self.client.post("/import/students", json={
            "rows": [
                {"full_name": "QA_IMP_Student 1", "phone": "0911000001", "class_id": self.class_id},
                {"full_name": "QA_IMP_Student 2", "phone": "0911000002", "class_id": self.class_id},
            ]
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["success_count"], 2)
        self.assertEqual(len(data["created_items"]), 2)

        # Verify persisted in DB
        db = SessionLocal()
        try:
            s1 = db.query(Student).filter(Student.full_name == "QA_IMP_Student 1").first()
            s2 = db.query(Student).filter(Student.full_name == "QA_IMP_Student 2").first()
            self.assertIsNotNone(s1)
            self.assertIsNotNone(s2)
        finally:
            db.close()

    def test_02_failure_on_first_row(self):
        """CASE 2 - FAILURE ON FIRST ROW: Expect 0 new rows."""
        res = self.client.post("/import/students", json={
            "rows": [
                {"full_name": "", "phone": "0911000001", "class_id": self.class_id},
                {"full_name": "QA_IMP_Valid_After_Fail", "phone": "0911000002", "class_id": self.class_id},
            ]
        })
        self.assertEqual(res.status_code, 400)
        db = SessionLocal()
        try:
            s = db.query(Student).filter(Student.full_name == "QA_IMP_Valid_After_Fail").first()
            self.assertIsNone(s)
        finally:
            db.close()

    def test_03_failure_in_middle(self):
        """CASE 3 - FAILURE IN MIDDLE: Expect 0 imported rows from this batch."""
        res = self.client.post("/import/students", json={
            "rows": [
                {"full_name": "QA_IMP_Mid_1", "phone": "0911000001", "class_id": self.class_id},
                {"full_name": "QA_IMP_Mid_2", "birthday": "INVALID_DATE_STRING"},
                {"full_name": "QA_IMP_Mid_3", "phone": "0911000003", "class_id": self.class_id},
            ]
        })
        self.assertEqual(res.status_code, 400)
        db = SessionLocal()
        try:
            s1 = db.query(Student).filter(Student.full_name == "QA_IMP_Mid_1").first()
            s3 = db.query(Student).filter(Student.full_name == "QA_IMP_Mid_3").first()
            self.assertIsNone(s1)
            self.assertIsNone(s3)
        finally:
            db.close()

    def test_04_failure_on_last_row(self):
        """CASE 4 - FAILURE ON LAST ROW: Expect 0 imported rows."""
        res = self.client.post("/import/students", json={
            "rows": [
                {"full_name": "QA_IMP_Last_1", "phone": "0911000001", "class_id": self.class_id},
                {"full_name": "QA_IMP_Last_2", "phone": "0911000002", "class_id": self.class_id},
                {"full_name": "", "phone": "0911000003"},
            ]
        })
        self.assertEqual(res.status_code, 400)
        db = SessionLocal()
        try:
            s1 = db.query(Student).filter(Student.full_name == "QA_IMP_Last_1").first()
            s2 = db.query(Student).filter(Student.full_name == "QA_IMP_Last_2").first()
            self.assertIsNone(s1)
            self.assertIsNone(s2)
        finally:
            db.close()

    @patch("app.routes.imports.Session.commit")
    def test_05_database_failure_after_flush(self, mock_commit):
        """CASE 5 - DATABASE FAILURE AFTER FLUSH: Verify rollback."""
        mock_commit.side_effect = SQLAlchemyError("Mocked DB Commit Failure")
        res = self.client.post("/import/teachers", json={
            "rows": [
                {"full_name": "QA_IMP_Teacher_FlushFail_1", "phone": "0988000001"},
                {"full_name": "QA_IMP_Teacher_FlushFail_2", "phone": "0988000002"},
            ]
        })
        self.assertEqual(res.status_code, 500)
        db = SessionLocal()
        try:
            t1 = db.query(Teacher).filter(Teacher.full_name == "QA_IMP_Teacher_FlushFail_1").first()
            t2 = db.query(Teacher).filter(Teacher.full_name == "QA_IMP_Teacher_FlushFail_2").first()
            self.assertIsNone(t1)
            self.assertIsNone(t2)
        finally:
            db.close()

    def test_06_relationship_atomicity(self):
        """CASE 6 - RELATIONSHIP ATOMICITY: Failure after parent + relationship created."""
        res = self.client.post("/import/students", json={
            "rows": [
                {"full_name": "QA_IMP_Rel_1", "class_name": "QA_IMP_New_Class_Rel"},
                {"full_name": "QA_IMP_Rel_2", "birthday": "INVALID_DATE_STRING"} # Fail here
            ]
        })
        self.assertEqual(res.status_code, 400)
        db = SessionLocal()
        try:
            s1 = db.query(Student).filter(Student.full_name == "QA_IMP_Rel_1").first()
            self.assertIsNone(s1)
            c = db.query(Class_).filter(Class_.name == "QA_IMP_New_Class_Rel").first()
            self.assertIsNone(c, "Dynamically created class should also be rolled back!")
        finally:
            db.close()

    def test_07_existing_data_must_survive(self):
        """CASE 7 - EXISTING DATA MUST SURVIVE: Ensure rollback only affects current batch."""
        # Setup existing data
        db = SessionLocal()
        try:
            t = Teacher(code="QA_IMP_T_EXIST", full_name="QA_IMP_Existing", status="active")
            db.add(t)
            db.commit()
        finally:
            db.close()

        # Trigger failed import
        res = self.client.post("/import/teachers", json={
            "rows": [
                {"full_name": "QA_IMP_New_Valid"},
                {"full_name": ""} # Invalid
            ]
        })
        self.assertEqual(res.status_code, 400)

        db = SessionLocal()
        try:
            t_exist = db.query(Teacher).filter(Teacher.code == "QA_IMP_T_EXIST").first()
            self.assertIsNotNone(t_exist, "Existing teacher must survive!")
            t_new = db.query(Teacher).filter(Teacher.full_name == "QA_IMP_New_Valid").first()
            self.assertIsNone(t_new, "New valid teacher must rollback!")
            
            # Cleanup
            db.delete(t_exist)
            db.commit()
        finally:
            db.close()
