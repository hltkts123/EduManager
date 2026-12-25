from app.database import SessionLocal, engine, Base
from app.models.user import User
from app.models.teacher import Teacher, TeacherSubject, TeacherGrade
from app.models.subject import Subject, SubjectGrade
from app.models.class_ import Class_, ClassTeacher, ClassSubject, ClassGrade
from app.models.student import Student, StudentClass
from app.models.lesson import Lesson
from app.models.attendance import Attendance
from app.models.tuition import TuitionInvoice, TuitionPayment
from app.middleware.auth import get_password_hash
from datetime import date, time, datetime, timedelta

def seed_data():
    db = SessionLocal()
    
    # 1. Admin & Test Role Users
    test_users = [
        {"username": "admin", "email": "admin@edumanager.vn", "role": "admin", "full_name": "Quản trị viên", "is_active": True},
        {"username": "teacher_test", "email": "teacher_test@edumanager.vn", "role": "teacher", "full_name": "Giáo viên Test", "is_active": True},
        {"username": "accountant_test", "email": "accountant_test@edumanager.vn", "role": "accountant", "full_name": "Kế toán Test", "is_active": True},
        {"username": "staff_test", "email": "staff_test@edumanager.vn", "role": "staff", "full_name": "Nhân viên Test", "is_active": True},
        {"username": "disabled_test", "email": "disabled_test@edumanager.vn", "role": "staff", "full_name": "Tài khoản Vô hiệu hóa", "is_active": False},
    ]
    for u in test_users:
        if not db.query(User).filter(User.username == u["username"]).first():
            pwd = "admin123" if u["username"] == "admin" else "testpassword123"
            new_user = User(
                username=u["username"],
                email=u["email"],
                password_hash=get_password_hash(pwd),
                full_name=u["full_name"],
                role=u["role"],
                is_active=u["is_active"]
            )
            db.add(new_user)
    db.commit()

    # 2. Subjects
    if db.query(Subject).count() == 0:
        subjects_data = [
            {"name": "Toán học", "notes": "Đại số và Hình học các cấp"},
            {"name": "Tiếng Anh", "notes": "Ngữ pháp, IELTS & Giao tiếp"},
            {"name": "Vật lý", "notes": "Cơ, Nhiệt, Điện, Quang"},
            {"name": "Hóa học", "notes": "Hóa vô cơ và hữu cơ"},
            {"name": "Ngữ văn", "notes": "Văn học & Rèn luyện kỹ năng viết"}
        ]
        for s_data in subjects_data:
            subj = Subject(**s_data, status="active")
            db.add(subj)
        db.commit()

    subjects = db.query(Subject).all()

    # 3. Teachers
    if db.query(Teacher).count() == 0:
        teachers_data = [
            {"code": "GV001", "full_name": "Nguyễn Văn Hưng", "phone": "0912345678", "email": "hung.nv@edumanager.vn", "gender": "male", "teaching_mode": "both", "calendar_color": "#2563EB", "notes": "Thạc sĩ Toán, 10 năm kinh nghiệm"},
            {"code": "GV002", "full_name": "Trần Thị Mai", "phone": "0923456789", "email": "mai.tt@edumanager.vn", "gender": "female", "teaching_mode": "both", "calendar_color": "#059669", "notes": "IELTS 8.0, chuyên luyện thi vào 10"},
            {"code": "GV003", "full_name": "Lê Quang Đức", "phone": "0934567890", "email": "duc.lq@edumanager.vn", "gender": "male", "teaching_mode": "offline", "calendar_color": "#D97706", "notes": "Chuyên luyện thi Chuyên và Đại học"},
            {"code": "GV004", "full_name": "Phạm Thị Lan", "phone": "0945678901", "email": "lan.pt@edumanager.vn", "gender": "female", "teaching_mode": "online", "calendar_color": "#DC2626", "notes": "Giáo viên trường chuyên"},
            {"code": "GV005", "full_name": "Hoàng Minh Tuấn", "phone": "0956789012", "email": "tuan.hm@edumanager.vn", "gender": "male", "teaching_mode": "offline", "calendar_color": "#7C3AED", "notes": "Chuyên bồi dưỡng học sinh giỏi Văn"}
        ]
        for idx, t_data in enumerate(teachers_data):
            t = Teacher(**t_data, status="active")
            db.add(t)
            db.commit()
            db.refresh(t)
            db.add(TeacherSubject(teacher_id=t.id, subject_id=subjects[idx % len(subjects)].id))
            for g in range(6, 13):
                db.add(TeacherGrade(teacher_id=t.id, grade=g))
        db.commit()

    teachers = db.query(Teacher).all()

    # Keep the demo teacher account usable with the teacher data-scope rules.
    # Teacher accounts must be linked to a concrete teacher profile; otherwise
    # academic endpoints intentionally fail closed with HTTP 403.
    teacher_test_user = db.query(User).filter(User.username == "teacher_test").first()
    if teacher_test_user and teacher_test_user.teacher_id is None and teachers:
        teacher_test_user.teacher_id = teachers[0].id
        db.commit()

    # 4. Classes
    if db.query(Class_).count() == 0:
        classes_data = [
            {"code": "LH001", "name": "Toán 8A - Nâng cao", "mode": "online", "default_fee": 800000, "fee_type": "per_session", "expected_sessions_month": None, "start_date": None, "location": None, "notes": "Luyện thi học sinh giỏi"},
            {"code": "LH002", "name": "Tiếng Anh 9B - Luyện thi vào 10", "mode": "online", "default_fee": 1000000, "fee_type": "per_session", "expected_sessions_month": None, "start_date": None, "location": None, "online_link": "https://teams.microsoft.com/l/meetup-join/english9b"},
            {"code": "LH003", "name": "Vật Lý 10 - Chuyên đề", "mode": "online", "default_fee": 120000, "fee_type": "per_session", "expected_sessions_month": None, "start_date": None, "location": None},
            {"code": "LH004", "name": "Hóa Học 11 - Cơ bản & Nâng cao", "mode": "online", "default_fee": 900000, "fee_type": "per_session", "expected_sessions_month": None, "start_date": None, "location": None, "online_link": "https://teams.microsoft.com/l/meetup-join/hoa11"},
            {"code": "LH005", "name": "Ngữ Văn 7 - Rèn kỹ năng viết", "mode": "online", "default_fee": 750000, "fee_type": "per_session", "expected_sessions_month": None, "start_date": None, "location": None}
        ]
        for idx, c_data in enumerate(classes_data):
            c = Class_(**c_data, status="active")
            db.add(c)
            db.commit()
            db.refresh(c)
            db.add(ClassTeacher(class_id=c.id, teacher_id=teachers[idx % len(teachers)].id))
            db.add(ClassSubject(class_id=c.id, subject_id=subjects[idx % len(subjects)].id))
            db.add(ClassGrade(class_id=c.id, grade=7 + idx))
        db.commit()

    classes = db.query(Class_).all()

    # 5. Students
    if db.query(Student).count() == 0:
        student_names = [
            ("Tùng Anh", "Nam", 8), ("Phương Anh", "Nữ", 9), ("Văn Hưng", "Nam", 10), ("Hải Đăng", "Nam", 8),
            ("Minh Khôi", "Nam", 9), ("Quỳnh Chi", "Nữ", 7), ("Đức Trọng", "Nam", 11), ("Thanh Thảo", "Nữ", 8),
            ("Gia Huy", "Nam", 9), ("Thu Hà", "Nữ", 10), ("Bảo Nam", "Nam", 7), ("Khánh Linh", "Nữ", 11),
            ("Anh Quân", "Nam", 8), ("Diệu Linh", "Nữ", 9), ("Hoàng Long", "Nam", 10), ("Trà My", "Nữ", 7),
            ("Quang Minh", "Nam", 8), ("Ngọc Mai", "Nữ", 9), ("Tuấn Kiệt", "Nam", 11), ("Hồng Nhung", "Nữ", 8)
        ]
        for idx, (name, gender_vi, grade) in enumerate(student_names):
            code = f"HS{str(idx + 1).zfill(3)}"
            gender = "male" if gender_vi == "Nam" else "female"
            st = Student(
                code=code,
                full_name=name,
                birthday=date(2010 + (12 - grade), 5, (idx % 28) + 1),
                gender=gender,
                grade=grade,
                status="active",
                father_name=f"Bố {name}",
                mother_name=f"Mẹ {name}",
                student_phone=f"038{str(idx+10).zfill(2)}5566",
                parent_phone=f"098{str(idx+10).zfill(2)}8899",
                email=f"hs{idx+1}@gmail.com",
                address=f"Số {idx*3 + 12}, Đường Cầu Giấy, Hà Nội",
                enrollment_date=date(2026, 9, 1),
                notes="Học sinh chăm chỉ, tiếp thu bài tốt"
            )
            db.add(st)
            db.commit()
            db.refresh(st)
            
            target_class = classes[idx % len(classes)]
            db.add(StudentClass(student_id=st.id, class_id=target_class.id, status="active", joined_at=date(2026, 9, 1)))
        db.commit()

    students = db.query(Student).all()

    # 6. Lessons (Timetable)
    if db.query(Lesson).count() == 0:
        base_monday = date.today() - timedelta(days=date.today().weekday())
        slots = [
            (time(14, 0), time(15, 30)),
            (time(15, 30), time(17, 0)),
            (time(17, 30), time(19, 0)),
            (time(19, 30), time(21, 0))
        ]
        for day_offset in range(7):
            cur_date = base_monday + timedelta(days=day_offset)
            for slot_idx in range(2):
                c_idx = (day_offset + slot_idx) % len(classes)
                cls = classes[c_idx]
                tch = teachers[c_idx % len(teachers)]
                sbj = subjects[c_idx % len(subjects)]
                st_time, end_time = slots[slot_idx]
                
                is_past = cur_date < date.today()
                lesson = Lesson(
                    class_id=cls.id,
                    subject_id=sbj.id,
                    teacher_id=tch.id,
                    date=cur_date,
                    start_time=st_time,
                    end_time=end_time,
                    mode=cls.mode,
                    location=cls.location or "Phòng học 1",
                    online_link=cls.online_link,
                    status="completed" if is_past else "scheduled",
                    notes=f"Buổi học theo TKB {cls.name}"
                )
                db.add(lesson)
        db.commit()

    lessons = db.query(Lesson).all()

    # 7. Attendance for completed lessons
    if db.query(Attendance).count() == 0:
        for lesson in lessons:
            if lesson.status == "completed":
                enrollments = db.query(StudentClass).filter(StudentClass.class_id == lesson.class_id).all()
                for enr in enrollments:
                    att = Attendance(
                        lesson_id=lesson.id,
                        student_id=enr.student_id,
                        status="present" if enr.student_id % 7 != 0 else "excused",
                        notes="Đến đúng giờ" if enr.student_id % 7 != 0 else "Nghỉ có phép - bận việc gia đình"
                    )
                    db.add(att)
        db.commit()

    # 8. Tuition Invoices (Month 2026-09)
    if db.query(TuitionInvoice).count() == 0:
        admin_user = db.query(User).filter(User.username == "admin").first()
        for idx, st in enumerate(students):
            enr = db.query(StudentClass).filter(StudentClass.student_id == st.id).first()
            if not enr:
                continue
            cls = db.query(Class_).filter(Class_.id == enr.class_id).first()
            fee = float(cls.default_fee) if cls else 800000.0
            
            if idx % 4 == 0:
                paid = fee
                status = "paid"
            elif idx % 4 == 1:
                paid = fee / 2
                status = "partial"
            elif idx % 4 == 2:
                paid = 0
                status = "overdue"
            else:
                paid = 0
                status = "unpaid"

            inv = TuitionInvoice(
                student_id=st.id,
                class_id=enr.class_id,
                period="2026-09",
                base_amount=fee,
                discount=0,
                surcharge=0,
                total_due=fee,
                total_paid=paid,
                remaining=fee - paid,
                due_date=date(2026, 9, 15),
                status=status,
                notes=f"Học phí tháng 09/2026 - {cls.name if cls else ''}"
            )
            db.add(inv)
            db.commit()
            db.refresh(inv)

            if paid > 0:
                pmt = TuitionPayment(
                    invoice_id=inv.id,
                    student_id=st.id,
                    amount=paid,
                    payment_date=datetime.now() - timedelta(days=idx),
                    method="transfer" if idx % 2 == 0 else "cash",
                    content=f"Thanh toán học phí T9 {st.full_name}",
                    recorded_by=admin_user.id if admin_user else None
                )
                db.add(pmt)
        db.commit()

    db.close()
    print("Seed data completed successfully!")

if __name__ == "__main__":
    Base.metadata.create_all(bind=engine)
    seed_data()

