"""
Durable regression tests for:
  - Recurring lesson scope editing (single / following / all_series)
  - Bulk PATCH partial update
  - Transaction atomicity for invalid bulk requests

Prefix all QA data with QA-REC-TEST- so it can be verified clean after teardown.
"""
import unittest
from datetime import date, time, timedelta
from fastapi.testclient import TestClient

from app.main import app
from app.database import SessionLocal
from app.models.lesson import Lesson, LessonStudent, LessonSeries
from app.models.class_ import Class_
from app.models.teacher import Teacher
from app.models.subject import Subject
from app.models.student import Student, StudentClass
from app.models.attendance import Attendance
from tests.helpers import get_auth_headers

PREFIX = "QA-REC-TEST-"
TOMORROW = date.today() + timedelta(days=30)


def _next_weekday(start: date, weekday: int) -> date:
    """Return earliest date >= start on the given weekday (Mon=0...Sun=6)."""
    days_ahead = weekday - start.weekday()
    if days_ahead < 0:
        days_ahead += 7
    return start + timedelta(days=days_ahead)


class TestRecurringScopeBulk(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.headers.update(get_auth_headers("admin"))
        cls.db = SessionLocal()

        # --- shared class ---
        cls_obj = Class_(
            code=f"{PREFIX}CLS",
            name=f"{PREFIX}Class",
            default_fee=500000,
        )
        cls.db.add(cls_obj)
        cls.db.commit()
        cls.db.refresh(cls_obj)
        cls.class_id = cls_obj.id

        # --- teachers ---
        tea_a = Teacher(code=f"{PREFIX}TA", full_name=f"{PREFIX}Teacher-A")
        tea_b = Teacher(code=f"{PREFIX}TB", full_name=f"{PREFIX}Teacher-B")
        cls.db.add_all([tea_a, tea_b])
        cls.db.commit()
        cls.db.refresh(tea_a)
        cls.db.refresh(tea_b)
        cls.teacher_a_id = tea_a.id
        cls.teacher_b_id = tea_b.id

        # --- subject ---
        sub = Subject(name=f"{PREFIX}Subject")
        cls.db.add(sub)
        cls.db.commit()
        cls.db.refresh(sub)
        cls.subject_id = sub.id

        # --- student (for attendance test) ---
        stu = Student(
            code=f"{PREFIX}STU",
            full_name=f"{PREFIX}Student",
            grade=10,
        )
        cls.db.add(stu)
        cls.db.commit()
        cls.db.refresh(stu)
        cls.student_id = stu.id

    @classmethod
    def tearDownClass(cls):
        db = cls.db
        try:
            # Collect QA lessons and their associated lesson_series_ids before deletion
            qa_lessons = (
                db.query(Lesson)
                .filter(Lesson.notes.like(f"{PREFIX}%"))
                .all()
            )
            qa_ids = [l.id for l in qa_lessons]
            series_ids = list({l.lesson_series_id for l in qa_lessons if l.lesson_series_id is not None})

            # Remove attendance records
            if qa_ids:
                db.query(Attendance).filter(
                    Attendance.lesson_id.in_(qa_ids)
                ).delete(synchronize_session=False)
                db.commit()

                # Remove lesson_students
                db.query(LessonStudent).filter(
                    LessonStudent.lesson_id.in_(qa_ids)
                ).delete(synchronize_session=False)
                db.commit()

            # Remove QA lessons (including soft-deleted)
            db.query(Lesson).filter(
                Lesson.notes.like(f"{PREFIX}%")
            ).delete(synchronize_session=False)
            db.commit()

            # Remove collected lesson_series before deleting class/teachers/subject (avoids FK constraint error)
            if series_ids:
                db.query(LessonSeries).filter(
                    LessonSeries.id.in_(series_ids)
                ).delete(synchronize_session=False)
                db.commit()

            # Remove student_class memberships
            db.query(StudentClass).filter(
                StudentClass.student_id == cls.student_id
            ).delete(synchronize_session=False)
            db.commit()

            # Remove student, teachers, subject
            db.query(Student).filter(Student.id == cls.student_id).delete(synchronize_session=False)
            db.query(Teacher).filter(Teacher.code.like(f"{PREFIX}%")).delete(synchronize_session=False)
            db.query(Subject).filter(Subject.name == f"{PREFIX}Subject").delete(synchronize_session=False)

            db.query(Class_).filter(Class_.code == f"{PREFIX}CLS").delete(synchronize_session=False)
            db.commit()
        finally:
            db.close()

    # ------------------------------------------------------------------
    # TEST 1 — SINGLE occurrence scope
    # ------------------------------------------------------------------
    def test_01_single_scope_updates_only_target_occurrence(self):
        """update_scope=single must change only the edited occurrence; IDs preserved."""
        start = _next_weekday(TOMORROW, 0)  # Monday
        res = self.client.post("/lessons", json={
            "class_id": self.class_id,
            "date": start.isoformat(),
            "start_time": "08:00",
            "end_time": "09:00",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [0],  # every Monday
            "end_type": "count",
            "end_count": 4,
            "notes": f"{PREFIX}Single",
        })
        self.assertEqual(res.status_code, 200, res.text)
        series_id = res.json()["series_id"]
        self.assertIsNotNone(series_id)

        db = SessionLocal()
        try:
            instances = (
                db.query(Lesson)
                .filter(Lesson.series_id == series_id, Lesson.deleted_at.is_(None))
                .order_by(Lesson.date)
                .all()
            )
            self.assertEqual(len(instances), 4)
            original_ids = [l.id for l in instances]
            original_locations = [l.location for l in instances]

            # Edit occurrence 2 (index 1) — single scope
            occ2_id = instances[1].id
            upd = self.client.put(f"/lessons/{occ2_id}", json={
                "update_scope": "single",
                "location": "QA-Room-SINGLE",
            })
            self.assertEqual(upd.status_code, 200, upd.text)

            db.expire_all()
            after = (
                db.query(Lesson)
                .filter(Lesson.series_id == series_id, Lesson.deleted_at.is_(None))
                .order_by(Lesson.date)
                .all()
            )
            after_ids = [l.id for l in after]
            after_locations = [l.location for l in after]

            # IDs preserved
            self.assertEqual(set(original_ids), set(after_ids), "Lesson IDs must be preserved after single edit")

            # Only occurrence 2 changed
            self.assertEqual(after_locations[0], original_locations[0], "Occurrence 1 must be unchanged")
            self.assertEqual(after_locations[1], "QA-Room-SINGLE", "Occurrence 2 must change")
            self.assertEqual(after_locations[2], original_locations[2], "Occurrence 3 must be unchanged")
            self.assertEqual(after_locations[3], original_locations[3], "Occurrence 4 must be unchanged")
        finally:
            db.close()

    # ------------------------------------------------------------------
    # TEST 2 — FOLLOWING scope
    # ------------------------------------------------------------------
    def test_02_following_scope_updates_current_and_future(self):
        """update_scope=following must update occurrence 3+ but NOT 1 and 2."""
        start = _next_weekday(TOMORROW + timedelta(days=7), 1)  # Tuesday
        res = self.client.post("/lessons", json={
            "class_id": self.class_id,
            "date": start.isoformat(),
            "start_time": "10:00",
            "end_time": "11:00",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [1],  # every Tuesday
            "end_type": "count",
            "end_count": 5,
            "notes": f"{PREFIX}Following",
        })
        self.assertEqual(res.status_code, 200, res.text)
        series_id = res.json()["series_id"]

        db = SessionLocal()
        try:
            instances = (
                db.query(Lesson)
                .filter(Lesson.series_id == series_id, Lesson.deleted_at.is_(None))
                .order_by(Lesson.date)
                .all()
            )
            self.assertEqual(len(instances), 5)
            occ3_id = instances[2].id  # occurrence 3

            upd = self.client.put(f"/lessons/{occ3_id}", json={
                "update_scope": "following",
                "location": "QA-Room-FOLLOWING",
            })
            self.assertEqual(upd.status_code, 200, upd.text)

            db.expire_all()
            new_series_id = upd.json().get("series_id")
            self.assertIsNotNone(new_series_id)
            self.assertNotEqual(new_series_id, series_id, "Following scope must split into a new series")

            # 1. 2 occurrences before cutoff remain in original series
            old_series = (
                db.query(Lesson)
                .filter(Lesson.series_id == series_id, Lesson.deleted_at.is_(None))
                .order_by(Lesson.date)
                .all()
            )
            self.assertEqual(len(old_series), 2, "2 occurrences before cutoff must remain in the original series")
            for l in old_series:
                self.assertNotEqual(l.location, "QA-Room-FOLLOWING", "Occurrence before cutoff must have unchanged location")
                self.assertLess(l.date, instances[2].date)

            # 2. 3 occurrences from cutoff onwards belong to new split series
            new_series = (
                db.query(Lesson)
                .filter(Lesson.series_id == new_series_id, Lesson.deleted_at.is_(None))
                .order_by(Lesson.date)
                .all()
            )
            self.assertEqual(len(new_series), 3, "3 occurrences from cutoff onwards must belong to the new split series")
            for l in new_series:
                self.assertEqual(l.location, "QA-Room-FOLLOWING", "Occurrence from cutoff onwards must have updated location")
                self.assertGreaterEqual(l.date, instances[2].date)

            self.assertEqual(len(old_series) + len(new_series), 5, "Total active occurrences must remain 5")
        finally:
            db.close()

    # ------------------------------------------------------------------
    # TEST 3 — ALL SERIES + wrong-series isolation
    # ------------------------------------------------------------------
    def test_03_all_series_updates_only_target_series(self):
        """update_scope=all_series must update Series A but not Series B."""
        base = TOMORROW + timedelta(days=14)
        start_a = _next_weekday(base, 2)  # Wednesday for series A
        start_b = _next_weekday(base, 3)  # Thursday for series B

        # Create Series A
        res_a = self.client.post("/lessons", json={
            "class_id": self.class_id,
            "date": start_a.isoformat(),
            "start_time": "08:00",
            "end_time": "09:00",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [2],
            "end_type": "count",
            "end_count": 3,
            "notes": f"{PREFIX}AllSeries-A",
        })
        self.assertEqual(res_a.status_code, 200, res_a.text)
        series_a_id = res_a.json()["series_id"]
        lesson_a_id = res_a.json()["id"]

        # Create Series B
        res_b = self.client.post("/lessons", json={
            "class_id": self.class_id,
            "date": start_b.isoformat(),
            "start_time": "08:00",
            "end_time": "09:00",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [3],
            "end_type": "count",
            "end_count": 3,
            "notes": f"{PREFIX}AllSeries-B",
        })
        self.assertEqual(res_b.status_code, 200, res_b.text)
        series_b_id = res_b.json()["series_id"]

        db = SessionLocal()
        try:
            b_before = (
                db.query(Lesson)
                .filter(Lesson.series_id == series_b_id, Lesson.deleted_at.is_(None))
                .order_by(Lesson.date)
                .all()
            )
            b_locs_before = [l.location for l in b_before]

            # Update all_series on Series A
            upd = self.client.put(f"/lessons/{lesson_a_id}", json={
                "update_scope": "all_series",
                "location": "QA-Room-ALL-SERIES",
            })
            self.assertEqual(upd.status_code, 200, upd.text)

            db.expire_all()
            a_after = (
                db.query(Lesson)
                .filter(Lesson.series_id == series_a_id, Lesson.deleted_at.is_(None))
                .order_by(Lesson.date)
                .all()
            )
            b_after = (
                db.query(Lesson)
                .filter(Lesson.series_id == series_b_id, Lesson.deleted_at.is_(None))
                .order_by(Lesson.date)
                .all()
            )

            # Series A should all be updated
            for l in a_after:
                self.assertEqual(l.location, "QA-Room-ALL-SERIES", f"Series A occurrence {l.id} must be updated")

            # Series B must be completely unchanged
            b_locs_after = [l.location for l in b_after]
            self.assertEqual(b_locs_before, b_locs_after, "Series B must be completely unchanged")
        finally:
            db.close()

    # ------------------------------------------------------------------
    # TEST 4 — COMPLETED PROTECTION
    # ------------------------------------------------------------------
    def test_04_completed_occurrence_protected_in_all_series(self):
        """Completed occurrences must NOT be overwritten in all_series scope."""
        start = _next_weekday(TOMORROW + timedelta(days=21), 4)  # Friday
        res = self.client.post("/lessons", json={
            "class_id": self.class_id,
            "date": start.isoformat(),
            "start_time": "14:00",
            "end_time": "15:00",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [4],
            "end_type": "count",
            "end_count": 3,
            "notes": f"{PREFIX}CompletedProt",
        })
        self.assertEqual(res.status_code, 200, res.text)
        series_id = res.json()["series_id"]

        db = SessionLocal()
        try:
            instances = (
                db.query(Lesson)
                .filter(Lesson.series_id == series_id, Lesson.deleted_at.is_(None))
                .order_by(Lesson.date)
                .all()
            )
            self.assertGreaterEqual(len(instances), 2)

            # Mark occurrence 1 as completed with a specific teacher
            comp_lesson = instances[0]
            comp_id = comp_lesson.id
            comp_lesson.status = "completed"
            comp_lesson.teacher_id = self.teacher_a_id
            comp_lesson.teacher_pay_rate = 999.99
            db.commit()

            anchor_id = instances[1].id

            # Run all_series update from occurrence 2 — try to change teacher
            upd = self.client.put(f"/lessons/{anchor_id}", json={
                "update_scope": "all_series",
                "teacher_id": self.teacher_b_id,
                "location": "QA-Room-PROTECTED",
            })
            self.assertEqual(upd.status_code, 200, upd.text)

            db.expire_all()
            comp_after = db.query(Lesson).filter(Lesson.id == comp_id).first()

            # Completed occurrence must be untouched
            self.assertEqual(comp_after.status, "completed", "Status must remain completed")
            self.assertEqual(comp_after.teacher_id, self.teacher_a_id, "Teacher must not change on completed occurrence")
            self.assertEqual(float(comp_after.teacher_pay_rate), 999.99, "Pay rate must be preserved on completed occurrence")
        finally:
            db.close()

    # ------------------------------------------------------------------
    # TEST 5 — ATTENDANCE PRESERVATION
    # ------------------------------------------------------------------
    def test_05_attendance_and_lesson_id_preserved_across_series_edit(self):
        """Attendance linked to a completed lesson must survive an all_series update."""
        start = _next_weekday(TOMORROW + timedelta(days=28), 0)  # Monday
        res = self.client.post("/lessons", json={
            "class_id": self.class_id,
            "date": start.isoformat(),
            "start_time": "09:00",
            "end_time": "10:00",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [0],
            "end_type": "count",
            "end_count": 3,
            "notes": f"{PREFIX}Attendance",
        })
        self.assertEqual(res.status_code, 200, res.text)
        series_id = res.json()["series_id"]

        db = SessionLocal()
        try:
            instances = (
                db.query(Lesson)
                .filter(Lesson.series_id == series_id, Lesson.deleted_at.is_(None))
                .order_by(Lesson.date)
                .all()
            )
            self.assertGreaterEqual(len(instances), 2)

            # Mark first occurrence completed and attach attendance
            comp = instances[0]
            comp.status = "completed"
            db.commit()

            att = Attendance(
                lesson_id=comp.id,
                student_id=self.student_id,
                status="present",
            )
            db.add(att)
            db.commit()
            db.refresh(att)
            att_id = att.id
            original_lesson_id = comp.id

            # Run all_series update
            anchor_id = instances[1].id
            upd = self.client.put(f"/lessons/{anchor_id}", json={
                "update_scope": "all_series",
                "location": "QA-Room-ATT",
            })
            self.assertEqual(upd.status_code, 200, upd.text)

            db.expire_all()
            att_after = db.query(Attendance).filter(Attendance.id == att_id).first()
            self.assertIsNotNone(att_after, "Attendance record must still exist")
            self.assertEqual(att_after.lesson_id, original_lesson_id, "Attendance.lesson_id must not change")
            self.assertEqual(att_after.status, "present", "Attendance status must not change")
            self.assertEqual(att_after.student_id, self.student_id, "Attendance student_id must not change")

            # Lesson ID of the completed occurrence must be preserved
            comp_after = db.query(Lesson).filter(Lesson.id == original_lesson_id).first()
            self.assertIsNotNone(comp_after, "Completed lesson must still exist with same ID")
        finally:
            db.close()

    # ------------------------------------------------------------------
    # TEST 6 — BULK PARTIAL PATCH (location only)
    # ------------------------------------------------------------------
    def test_06_bulk_partial_patch_location_only(self):
        """Bulk PATCH with only location must not change teacher/subject/mode/status/time."""
        db = SessionLocal()
        try:
            lessons = []
            for i in range(3):
                l = Lesson(
                    class_id=self.class_id,
                    teacher_id=self.teacher_a_id,
                    subject_id=self.subject_id,
                    date=TOMORROW + timedelta(days=60 + i),
                    start_time=time(8, 0),
                    end_time=time(9, 0),
                    mode="offline",
                    location=f"OrigRoom-{i}",
                    status="scheduled",
                    periods=1,
                    notes=f"{PREFIX}BulkLoc-{i}",
                )
                db.add(l)
            db.commit()
            for l in lessons:
                db.refresh(l)

            # Reload from DB
            qa_lessons = (
                db.query(Lesson)
                .filter(Lesson.notes.like(f"{PREFIX}BulkLoc-%"))
                .order_by(Lesson.date)
                .all()
            )
            ids = [l.id for l in qa_lessons]
            before_teachers = [l.teacher_id for l in qa_lessons]
            before_subjects = [l.subject_id for l in qa_lessons]
            before_modes = [l.mode for l in qa_lessons]
            before_status = [l.status for l in qa_lessons]
            before_start = [str(l.start_time) for l in qa_lessons]
            before_end = [str(l.end_time) for l in qa_lessons]
        finally:
            db.close()

        # Send PATCH with only location
        res = self.client.patch("/lessons/bulk", json={
            "lesson_ids": ids,
            "changes": {"location": "QA Room 202"},
        })
        self.assertEqual(res.status_code, 200, res.text)

        db2 = SessionLocal()
        try:
            after = (
                db2.query(Lesson)
                .filter(Lesson.id.in_(ids))
                .order_by(Lesson.date)
                .all()
            )
            for i, l in enumerate(after):
                self.assertEqual(l.location, "QA Room 202", f"Lesson {l.id} location must change")
                self.assertEqual(l.teacher_id, before_teachers[i], f"Lesson {l.id} teacher must be unchanged")
                self.assertEqual(l.subject_id, before_subjects[i], f"Lesson {l.id} subject must be unchanged")
                self.assertEqual(l.mode, before_modes[i], f"Lesson {l.id} mode must be unchanged")
                self.assertEqual(l.status, before_status[i], f"Lesson {l.id} status must be unchanged")
        finally:
            db2.close()

    # ------------------------------------------------------------------
    # TEST 7 — BULK TEACHER-ONLY PATCH
    # ------------------------------------------------------------------
    def test_07_bulk_patch_teacher_only(self):
        """Bulk PATCH with only teacher_id must not change location/subject/mode/status."""
        db = SessionLocal()
        try:
            for i in range(3):
                l = Lesson(
                    class_id=self.class_id,
                    teacher_id=self.teacher_a_id,
                    subject_id=self.subject_id,
                    date=TOMORROW + timedelta(days=70 + i),
                    start_time=time(10, 0),
                    end_time=time(11, 0),
                    mode="offline",
                    location=f"TeacherRoom-{i}",
                    status="scheduled",
                    periods=1,
                    notes=f"{PREFIX}BulkTeacher-{i}",
                )
                db.add(l)
            db.commit()

            qa_lessons = (
                db.query(Lesson)
                .filter(Lesson.notes.like(f"{PREFIX}BulkTeacher-%"))
                .order_by(Lesson.date)
                .all()
            )
            ids = [l.id for l in qa_lessons]
            before_locs = [l.location for l in qa_lessons]
            before_modes = [l.mode for l in qa_lessons]
            before_status = [l.status for l in qa_lessons]
        finally:
            db.close()

        res = self.client.patch("/lessons/bulk", json={
            "lesson_ids": ids,
            "changes": {"teacher_id": self.teacher_b_id},
        })
        self.assertEqual(res.status_code, 200, res.text)

        db2 = SessionLocal()
        try:
            after = (
                db2.query(Lesson)
                .filter(Lesson.id.in_(ids))
                .order_by(Lesson.date)
                .all()
            )
            for i, l in enumerate(after):
                self.assertEqual(l.teacher_id, self.teacher_b_id, f"Lesson {l.id} teacher must change to B")
                self.assertEqual(l.location, before_locs[i], f"Lesson {l.id} location must be unchanged")
                self.assertEqual(l.mode, before_modes[i], f"Lesson {l.id} mode must be unchanged")
                self.assertEqual(l.status, before_status[i], f"Lesson {l.id} status must be unchanged")
        finally:
            db2.close()

    # ------------------------------------------------------------------
    # TEST 8 — INVALID BULK ROLLBACK
    # ------------------------------------------------------------------
    def test_08_bulk_invalid_payload_rejected_atomically(self):
        """Empty lesson_ids or empty changes must return 400 with no DB mutation."""
        db = SessionLocal()
        try:
            lessons_before = (
                db.query(Lesson)
                .filter(Lesson.notes.like(f"{PREFIX}BulkLoc-%"))
                .order_by(Lesson.date)
                .all()
            )
            ids = [l.id for l in lessons_before]
            locs_before = [l.location for l in lessons_before]
        finally:
            db.close()

        # Empty lesson_ids
        res1 = self.client.patch("/lessons/bulk", json={"lesson_ids": [], "changes": {"location": "X"}})
        self.assertEqual(res1.status_code, 400)

        # Empty changes
        res2 = self.client.patch("/lessons/bulk", json={"lesson_ids": ids, "changes": {}})
        self.assertEqual(res2.status_code, 400)

        # Verify no DB mutation
        db2 = SessionLocal()
        try:
            locs_after = [
                l.location
                for l in db2.query(Lesson).filter(Lesson.id.in_(ids)).order_by(Lesson.date).all()
            ]
            self.assertEqual(locs_before, locs_after, "No location change expected after failed bulk requests")
        finally:
            db2.close()

    # ------------------------------------------------------------------
    # TEST 9 — SOFT-DELETED OCCURRENCE NOT RESURRECTED
    # ------------------------------------------------------------------
    def test_09_soft_deleted_occurrence_not_revived_in_series_update(self):
        """Soft-deleted occurrences must not be resurrected or unexpectedly changed."""
        start = _next_weekday(TOMORROW + timedelta(days=56), 1)  # Tuesday
        res = self.client.post("/lessons", json={
            "class_id": self.class_id,
            "date": start.isoformat(),
            "start_time": "13:00",
            "end_time": "14:00",
            "is_recurring": True,
            "recurrence_type": "weekly",
            "repeat_interval": 1,
            "repeat_days": [1],
            "end_type": "count",
            "end_count": 3,
            "notes": f"{PREFIX}SoftDelete",
        })
        self.assertEqual(res.status_code, 200, res.text)
        series_id = res.json()["series_id"]
        anchor_id = res.json()["id"]

        db = SessionLocal()
        try:
            instances = (
                db.query(Lesson)
                .filter(Lesson.series_id == series_id, Lesson.deleted_at.is_(None))
                .order_by(Lesson.date)
                .all()
            )
            self.assertGreaterEqual(len(instances), 2)

            # Soft-delete occurrence 2
            del_id = instances[1].id
            del_res = self.client.delete(f"/lessons/{del_id}")
            self.assertEqual(del_res.status_code, 200)

            # Now run single scope update on occurrence 1
            upd = self.client.put(f"/lessons/{anchor_id}", json={
                "update_scope": "single",
                "location": "QA-SoftDelete-Updated",
            })
            self.assertEqual(upd.status_code, 200)

            db.expire_all()
            # The soft-deleted occurrence must remain deleted (not resurrected)
            deleted_after = db.query(Lesson).filter(Lesson.id == del_id).first()
            self.assertIsNotNone(deleted_after, "Soft-deleted lesson row must still exist in DB")
            self.assertIsNotNone(deleted_after.deleted_at, "Soft-deleted lesson must remain deleted (not resurrected)")
        finally:
            db.close()

    # ------------------------------------------------------------------
    # TEST 10 — BULK START_TIME PRESERVES EACH LESSON'S OWN END_TIME
    # ------------------------------------------------------------------
    def test_10_bulk_patch_preserves_independent_end_times(self):
        """Changing only start_time via PATCH /lessons/bulk must keep each lesson's own end_time."""
        db = SessionLocal()
        try:
            l1 = Lesson(
                class_id=self.class_id,
                teacher_id=self.teacher_a_id,
                subject_id=self.subject_id,
                date=TOMORROW + timedelta(days=90),
                start_time=time(8, 0),
                end_time=time(9, 0),
                status="scheduled",
                notes=f"{PREFIX}BulkTime-1",
            )
            l2 = Lesson(
                class_id=self.class_id,
                teacher_id=self.teacher_a_id,
                subject_id=self.subject_id,
                date=TOMORROW + timedelta(days=91),
                start_time=time(8, 0),
                end_time=time(10, 30),
                status="scheduled",
                notes=f"{PREFIX}BulkTime-2",
            )
            db.add_all([l1, l2])
            db.commit()
            db.refresh(l1)
            db.refresh(l2)
            l1_id, l2_id = l1.id, l2.id
        finally:
            db.close()

        res = self.client.patch("/lessons/bulk", json={
            "lesson_ids": [l1_id, l2_id],
            "changes": {"start_time": "08:30"},
        })
        self.assertEqual(res.status_code, 200, res.text)

        db2 = SessionLocal()
        try:
            after_1 = db2.query(Lesson).filter(Lesson.id == l1_id).one()
            after_2 = db2.query(Lesson).filter(Lesson.id == l2_id).one()
            self.assertEqual(after_1.start_time, time(8, 30))
            self.assertEqual(after_1.end_time, time(9, 0))
            self.assertEqual(after_2.start_time, time(8, 30))
            self.assertEqual(after_2.end_time, time(10, 30))
        finally:
            db2.close()

    # ------------------------------------------------------------------
    # TEST 11 — BULK PATCH REJECTS PROTECTED LESSONS & EXTRA FIELDS
    # ------------------------------------------------------------------
    def test_11_bulk_patch_rejects_protected_lessons_and_invalid_fields(self):
        """Protected lessons block the bulk update atomically; unknown fields fail Pydantic 422."""
        db = SessionLocal()
        try:
            protected = Lesson(
                class_id=self.class_id,
                teacher_id=self.teacher_a_id,
                subject_id=self.subject_id,
                date=TOMORROW + timedelta(days=95),
                start_time=time(14, 0),
                end_time=time(15, 0),
                location="Protected-Orig",
                status="completed",
                notes=f"{PREFIX}BulkProtected-1",
            )
            unprotected = Lesson(
                class_id=self.class_id,
                teacher_id=self.teacher_a_id,
                subject_id=self.subject_id,
                date=TOMORROW + timedelta(days=96),
                start_time=time(14, 0),
                end_time=time(15, 0),
                location="Unprotected-Orig",
                status="scheduled",
                notes=f"{PREFIX}BulkProtected-2",
            )
            db.add_all([protected, unprotected])
            db.commit()
            db.refresh(protected)
            db.refresh(unprotected)
            prot_id, unprot_id = protected.id, unprotected.id
        finally:
            db.close()

        blocked = self.client.patch("/lessons/bulk", json={
            "lesson_ids": [prot_id, unprot_id],
            "changes": {"location": "Should-Not-Apply"},
        })
        self.assertEqual(blocked.status_code, 400, blocked.text)

        db2 = SessionLocal()
        try:
            self.assertEqual(db2.query(Lesson).filter(Lesson.id == prot_id).one().location, "Protected-Orig")
            self.assertEqual(db2.query(Lesson).filter(Lesson.id == unprot_id).one().location, "Unprotected-Orig")
        finally:
            db2.close()

        extra_field = self.client.patch("/lessons/bulk", json={
            "lesson_ids": [unprot_id],
            "changes": {"date": "2026-12-31"},
        })
        self.assertEqual(extra_field.status_code, 422, extra_field.text)

        invalid_status = self.client.patch("/lessons/bulk", json={
            "lesson_ids": [unprot_id],
            "changes": {"status": "bogus_status"},
        })
        self.assertEqual(invalid_status.status_code, 422, invalid_status.text)


if __name__ == "__main__":
    unittest.main()
