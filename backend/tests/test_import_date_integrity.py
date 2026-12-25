import unittest
import io
import openpyxl
from datetime import date
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.class_ import Class_
from app.models.teacher import Teacher
from app.models.lesson import Lesson

from tests.helpers import get_auth_headers

client = TestClient(app)
client.headers.update(get_auth_headers("admin"))

class TestImportDateIntegrityAndClassValidation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        db = SessionLocal()
        cls.created_lesson_ids = []
        cls.created_class_ids = []
        try:
            cls.cls_obj = db.query(Class_).filter(Class_.deleted_at.is_(None)).first()
            cls.tch_obj = db.query(Teacher).filter(Teacher.deleted_at.is_(None)).first()
            assert cls.cls_obj is not None, "Class required for test"
            assert cls.tch_obj is not None, "Teacher required for test"
            cls.class_id = cls.cls_obj.id
            cls.teacher_id = cls.tch_obj.id
        finally:
            db.close()

    @classmethod
    def tearDownClass(cls):
        db = SessionLocal()
        try:
            if cls.created_lesson_ids:
                db.query(Lesson).filter(Lesson.id.in_(cls.created_lesson_ids)).delete(synchronize_session=False)
            if cls.created_class_ids:
                db.query(Class_).filter(Class_.id.in_(cls.created_class_ids)).delete(synchronize_session=False)
            db.commit()
        finally:
            db.close()

    def test_import_user_schedule_dates(self):
        """User dataset with DD/MM/YYYY dates must be preserved exactly."""
        test_rows = [
            {'class_id': self.class_id, 'teacher_id': self.teacher_id, 'date': '14/09/2026', 'start_time': '14:00', 'end_time': '15:30'},
            {'class_id': self.class_id, 'teacher_id': self.teacher_id, 'date': '14/09/2026', 'start_time': '15:30', 'end_time': '17:00'},
            {'class_id': self.class_id, 'teacher_id': self.teacher_id, 'date': '17/09/2026', 'start_time': '14:00', 'end_time': '15:30'},
            {'class_id': self.class_id, 'teacher_id': self.teacher_id, 'date': '18/09/2026', 'start_time': '14:00', 'end_time': '15:30'},
            {'class_id': self.class_id, 'teacher_id': self.teacher_id, 'date': '21/09/2026', 'start_time': '09:30', 'end_time': '11:00'},
        ]
        res = client.post('/import/lessons', json={'rows': test_rows})
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data['success_count'], 5)
        self.assertEqual(data['failed_count'], 0)

        expected_dates = ['2026-09-14', '2026-09-14', '2026-09-17', '2026-09-18', '2026-09-21']
        created_dates = [item['date'] for item in data['created_items']]
        self.assertEqual(created_dates, expected_dates)

        # Record IDs for cleanup and verify via GET /lessons/{id}
        for item, exp_date in zip(data['created_items'], expected_dates):
            self.created_lesson_ids.append(item['id'])
            les_res = client.get(f"/lessons/{item['id']}")
            self.assertEqual(les_res.status_code, 200)
            self.assertEqual(les_res.json()['date'], exp_date)

    def test_import_boundary_dates(self):
        """Boundary dates (month starts, month ends, year ends) must preserve exact dates."""
        boundary_rows = [
            {'class_id': self.class_id, 'date': '2026-09-01', 'start_time': '08:00', 'end_time': '09:30'},
            {'class_id': self.class_id, 'date': '30/09/2026', 'start_time': '08:00', 'end_time': '09:30'},
            {'class_id': self.class_id, 'date': '31/12/2026', 'start_time': '08:00', 'end_time': '09:30'},
            {'class_id': self.class_id, 'date': '2027-01-01', 'start_time': '08:00', 'end_time': '09:30'},
            {'class_id': self.class_id, 'date': '01/01/2027', 'start_time': '08:00', 'end_time': '09:30'},
        ]
        res = client.post('/import/lessons', json={'rows': boundary_rows})
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data['success_count'], 5)
        expected = ['2026-09-01', '2026-09-30', '2026-12-31', '2027-01-01', '2027-01-01']
        actual = [item['date'] for item in data['created_items']]
        self.assertEqual(actual, expected)
        for item in data['created_items']:
            self.created_lesson_ids.append(item['id'])

    def test_parse_excel_date_cells(self):
        """Excel cells formatted as native date objects or DD/MM/YYYY text are parsed properly."""
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.append(['class_name', 'date', 'start_time', 'end_time'])
        ws.append(['Toan 9', date(2026, 9, 14), '14:00', '15:30'])
        ws.append(['Toan 9', '17/09/2026', '14:00', '15:30'])
        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        files = {'file': ('test.xlsx', buf.getvalue(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}
        res = client.post('/import/parse-file', files=files)
        self.assertEqual(res.status_code, 200)
        rows = res.json()['raw_rows']
        self.assertEqual(rows[0][1], '2026-09-14')
        self.assertEqual(rows[1][1], '17/09/2026')

    def test_class_edit_date_validation_scenarios(self):
        """Test Case E (empty strings convert to None), Case F (valid dates), Case G (invalid dates reject)."""
        # Case E: empty strings for start_date and end_date -> 200 OK, dates are None
        res_e = client.put(f'/classes/{self.class_id}', json={'name': self.cls_obj.name, 'start_date': '', 'end_date': ''})
        self.assertEqual(res_e.status_code, 200)
        self.assertIsNone(res_e.json()['start_date'])
        self.assertIsNone(res_e.json()['end_date'])

        # Case F: valid YYYY-MM-DD date -> 200 OK
        res_f = client.put(f'/classes/{self.class_id}', json={'name': self.cls_obj.name, 'start_date': '2026-09-01', 'end_date': '2026-12-31'})
        self.assertEqual(res_f.status_code, 200)
        self.assertEqual(res_f.json()['start_date'], '2026-09-01')
        self.assertEqual(res_f.json()['end_date'], '2026-12-31')

        # Case G: invalid date format -> 422 Unprocessable Entity
        res_g = client.put(f'/classes/{self.class_id}', json={'name': self.cls_obj.name, 'end_date': 'invalid-date'})
        self.assertEqual(res_g.status_code, 422)

if __name__ == '__main__':
    unittest.main()
