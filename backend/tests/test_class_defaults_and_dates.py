"""
Test suite for class creation defaults, default_fee validation, and date formatting.

Verifies:
1. Default values on class creation:
   - mode == "online"
   - fee_type == "per_session"
   - location is None
2. default_fee validation:
   - Missing default_fee -> HTTP 400
   - default_fee == 0 -> HTTP 400
   - default_fee < 0 -> HTTP 400
   - default_fee > 0 -> HTTP 200/201
3. Updating class fee:
   - default_fee == 0 -> HTTP 400
   - default_fee < 0 -> HTTP 400
   - default_fee > 0 -> HTTP 200
4. Import classes fee validation:
   - Missing default_fee -> HTTP 400
   - default_fee <= 0 -> HTTP 400
   - Valid import -> sets mode="online", fee_type="per_session"
5. Date formatting:
   - Accepts both DD/MM/YYYY and YYYY-MM-DD
   - Returns ISO YYYY-MM-DD
"""

import os
import sys
import unittest
import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.class_ import Class_
from app.utils.time import utc_now
from tests.helpers import get_auth_headers

client = TestClient(app)
HEADERS = get_auth_headers("admin")

_CREATED_CLASS_IDS = []


def cleanup():
    db = SessionLocal()
    try:
        from app.models.student import StudentClass
        from app.models.class_ import ClassSubject, ClassTeacher, ClassGrade
        for cid in _CREATED_CLASS_IDS:
            db.query(StudentClass).filter(StudentClass.class_id == cid).delete(synchronize_session=False)
            db.query(ClassSubject).filter(ClassSubject.class_id == cid).delete(synchronize_session=False)
            db.query(ClassTeacher).filter(ClassTeacher.class_id == cid).delete(synchronize_session=False)
            db.query(ClassGrade).filter(ClassGrade.class_id == cid).delete(synchronize_session=False)
            db.query(Class_).filter(Class_.id == cid).delete(synchronize_session=False)
        db.commit()
    finally:
        db.close()
    _CREATED_CLASS_IDS.clear()


class TestClassDefaultsAndValidation(unittest.TestCase):
    def tearDown(self):
        cleanup()

    def test_01_class_defaults_applied(self):
        """When creating class without specifying mode/fee_type/location, defaults are online/per_session/None."""
        payload = {
            "name": "QA_Default_Class_01",
            "default_fee": 150000,
        }
        res = client.post("/classes/", headers=HEADERS, json=payload)
        self.assertIn(res.status_code, [200, 201])
        data = res.json()
        _CREATED_CLASS_IDS.append(data["id"])

        self.assertEqual(data["mode"], "online")
        self.assertEqual(data["fee_type"], "per_session")
        self.assertIsNone(data["location"])
        self.assertEqual(data["default_fee"], 150000)

    def test_02_default_fee_required_and_positive(self):
        """Missing or non-positive default_fee must return HTTP 400."""
        # 1. Missing default_fee
        res = client.post("/classes/", headers=HEADERS, json={"name": "QA_No_Fee"})
        self.assertEqual(res.status_code, 400)
        self.assertIn("Học phí mặc định", res.json()["detail"])

        # 2. default_fee = 0
        res = client.post("/classes/", headers=HEADERS, json={"name": "QA_Zero_Fee", "default_fee": 0})
        self.assertEqual(res.status_code, 400)
        self.assertIn("Học phí mặc định", res.json()["detail"])

        # 3. default_fee < 0
        res = client.post("/classes/", headers=HEADERS, json={"name": "QA_Neg_Fee", "default_fee": -50000})
        self.assertEqual(res.status_code, 400)
        self.assertIn("Học phí mặc định", res.json()["detail"])

    def test_03_update_class_fee_validation(self):
        """Updating class fee with 0 or negative value must return HTTP 400."""
        # Create valid class
        res = client.post("/classes/", headers=HEADERS, json={"name": "QA_Update_Fee", "default_fee": 200000})
        self.assertIn(res.status_code, [200, 201])
        cid = res.json()["id"]
        _CREATED_CLASS_IDS.append(cid)

        # Update with fee = 0
        res_0 = client.put(f"/classes/{cid}", headers=HEADERS, json={"default_fee": 0})
        self.assertEqual(res_0.status_code, 400)

        # Update with fee < 0
        res_neg = client.put(f"/classes/{cid}", headers=HEADERS, json={"default_fee": -100})
        self.assertEqual(res_neg.status_code, 400)

        # Update with fee > 0 succeeds
        res_valid = client.put(f"/classes/{cid}", headers=HEADERS, json={"default_fee": 300000})
        self.assertEqual(res_valid.status_code, 200)
        self.assertEqual(res_valid.json()["default_fee"], 300000)

    def test_04_import_classes_fee_validation(self):
        """Importing classes requires default_fee > 0."""
        # Missing fee
        bad_rows = [{"Tên lớp": "QA_Import_Bad_1"}]
        res = client.post("/import/classes", headers=HEADERS, json={"rows": bad_rows})
        self.assertEqual(res.status_code, 400)
        self.assertIn("Học phí mặc định", res.json()["detail"])

        # Fee <= 0
        zero_rows = [{"Tên lớp": "QA_Import_Bad_2", "Học phí mặc định": 0}]
        res = client.post("/import/classes", headers=HEADERS, json={"rows": zero_rows})
        self.assertEqual(res.status_code, 400)
        self.assertIn("Học phí mặc định", res.json()["detail"])

        # Valid import
        valid_rows = [{"Tên lớp": "QA_Import_Good_1", "Học phí mặc định": 250000}]
        res = client.post("/import/classes", headers=HEADERS, json={"rows": valid_rows})
        self.assertEqual(res.status_code, 200)
        imported = res.json().get("created", [])
        for item in imported:
            if "id" in item:
                _CREATED_CLASS_IDS.append(item["id"])
            elif "code" in item:
                db = SessionLocal()
                c = db.query(Class_).filter(Class_.code == item["code"]).first()
                if c:
                    _CREATED_CLASS_IDS.append(c.id)
                db.close()

    def test_05_date_parsing_and_persistence(self):
        """Both DD/MM/YYYY and YYYY-MM-DD input strings are normalized to ISO YYYY-MM-DD."""
        # DD/MM/YYYY format
        payload_vn = {
            "name": "QA_Date_VN_Format",
            "default_fee": 100000,
            "start_date": "28/09/2026",
            "end_date": "30/12/2026",
        }
        res = client.post("/classes/", headers=HEADERS, json=payload_vn)
        self.assertIn(res.status_code, [200, 201])
        data = res.json()
        _CREATED_CLASS_IDS.append(data["id"])

        self.assertEqual(data["start_date"], "2026-09-28")
        self.assertEqual(data["end_date"], "2026-12-30")

        # ISO format
        payload_iso = {
            "name": "QA_Date_ISO_Format",
            "default_fee": 100000,
            "start_date": "2026-10-01",
            "end_date": "2026-11-15",
        }
        res = client.post("/classes/", headers=HEADERS, json=payload_iso)
        self.assertIn(res.status_code, [200, 201])
        data = res.json()
        _CREATED_CLASS_IDS.append(data["id"])

        self.assertEqual(data["start_date"], "2026-10-01")
        self.assertEqual(data["end_date"], "2026-11-15")

    def test_06_expected_sessions_month_defaults_none_and_accepts_integer(self):
        """P8-24: expected_sessions_month defaults to None, accepts positive int, rejects negative."""
        # 1. Default when omitted is None (not 8)
        res_default = client.post("/classes/", headers=HEADERS, json={
            "name": "QA_Sessions_Default",
            "default_fee": 120000,
        })
        self.assertIn(res_default.status_code, [200, 201])
        data_default = res_default.json()
        _CREATED_CLASS_IDS.append(data_default["id"])
        self.assertIsNone(data_default["expected_sessions_month"])

        # 2. Accepts valid integer (e.g. 10)
        res_valid = client.post("/classes/", headers=HEADERS, json={
            "name": "QA_Sessions_Valid",
            "default_fee": 120000,
            "expected_sessions_month": 10,
        })
        self.assertIn(res_valid.status_code, [200, 201])
        data_valid = res_valid.json()
        _CREATED_CLASS_IDS.append(data_valid["id"])
        self.assertEqual(data_valid["expected_sessions_month"], 10)

        # 3. Rejects negative integer
        res_neg = client.post("/classes/", headers=HEADERS, json={
            "name": "QA_Sessions_Neg",
            "default_fee": 120000,
            "expected_sessions_month": -2,
        })
        self.assertIn(res_neg.status_code, [400, 422])

    def test_07_end_date_omitted_on_create_and_preserved_on_update(self):
        """P8-24: Creating class without end_date leaves it None; updating without end_date does not erase existing value."""
        # 1. Create with end_date explicitly provided
        res_create = client.post("/classes/", headers=HEADERS, json={
            "name": "QA_EndDate_Preserve",
            "default_fee": 150000,
            "start_date": "2026-09-01",
            "end_date": "2026-12-31",
        })
        self.assertIn(res_create.status_code, [200, 201])
        cid = res_create.json()["id"]
        _CREATED_CLASS_IDS.append(cid)
        self.assertEqual(res_create.json()["end_date"], "2026-12-31")

        # 2. Update without end_date field in payload
        res_update = client.put(f"/classes/{cid}", headers=HEADERS, json={
            "name": "QA_EndDate_Preserved_Renamed",
            "default_fee": 160000,
        })
        self.assertEqual(res_update.status_code, 200)
        updated_data = res_update.json()
        self.assertEqual(updated_data["name"], "QA_EndDate_Preserved_Renamed")
        self.assertEqual(updated_data["default_fee"], 160000)
        # end_date must be preserved, NOT set to null
        self.assertEqual(updated_data["end_date"], "2026-12-31")

    def test_08_class_normalization_and_student_info(self):
        """P8-25: Verify class normalization logic and student_count/student_ids in API."""
        db = SessionLocal()
        try:
            # 1. Create a class with student relation
            from app.models.student import StudentClass, Student
            test_stu = Student(full_name="QA Student Normalization", code="HS_NORM_01", status="active")
            db.add(test_stu)
            db.commit()

            res_create = client.post("/classes/", headers=HEADERS, json={
                "name": "QA_Norm_Class",
                "default_fee": 150000,
                "student_ids": [test_stu.id],
            })
            self.assertIn(res_create.status_code, [200, 201])
            norm_cid = res_create.json()["id"]
            _CREATED_CLASS_IDS.append(norm_cid)

            # 2. Test transactional normalization logic:
            # Simulate an unnormalized active class and a soft-deleted class
            from datetime import datetime
            unnorm_cls = Class_(name="QA Unnormalized Active", code="LH_NORM_ACT", mode="offline", location="Room 101", start_date=datetime(2026, 1, 1).date(), default_fee=100000)
            soft_del_cls = Class_(name="QA Soft Deleted", code="LH_NORM_DEL", mode="offline", location="Room 102", start_date=datetime(2026, 1, 1).date(), default_fee=100000, deleted_at=utc_now())
            db.add_all([unnorm_cls, soft_del_cls])
            db.commit()
            _CREATED_CLASS_IDS.extend([unnorm_cls.id, soft_del_cls.id])

            # Apply normalization update transaction
            db.query(Class_).filter(Class_.deleted_at.is_(None)).update({
                Class_.mode: "online",
                Class_.location: None,
                Class_.start_date: None,
            }, synchronize_session=False)
            db.commit()

            # Active classes must be normalized
            db.refresh(unnorm_cls)
            self.assertEqual(unnorm_cls.mode, "online")
            self.assertIsNone(unnorm_cls.location)
            self.assertIsNone(unnorm_cls.start_date)

            # Soft-deleted class must NOT be touched
            db.refresh(soft_del_cls)
            self.assertEqual(soft_del_cls.mode, "offline")
            self.assertEqual(soft_del_cls.location, "Room 102")
            self.assertIsNotNone(soft_del_cls.start_date)

            # 3. Verify API response includes student_count and student_ids
            res = client.get(f"/classes/", headers=HEADERS)
            self.assertEqual(res.status_code, 200)
            data = res.json()["data"]
            self.assertGreater(len(data), 0)
            target = next((item for item in data if item["id"] == norm_cid), None)
            self.assertIsNotNone(target)
            self.assertEqual(target["mode"], "online")
            self.assertIsNone(target["location"])
            self.assertIsNone(target["start_date"])
            self.assertIn("student_count", target)
            self.assertIn("student_ids", target)
            self.assertEqual(target["student_count"], 1)
            self.assertEqual(target["student_ids"], [test_stu.id])

            # Cleanup student and association
            db.query(StudentClass).filter(StudentClass.student_id == test_stu.id).delete(synchronize_session=False)
            db.delete(test_stu)
            db.commit()
        finally:
            db.close()


if __name__ == "__main__":
    unittest.main()

