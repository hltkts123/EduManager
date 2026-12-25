# EduManager v2.0 - Database Schema

The system uses a relational database structure managed by SQLAlchemy 2.0.

## 1. Core Entities

*   **Users (`users`):** System administrators, staff, etc.
    *   Fields: `id`, `username`, `email`, `password_hash`, `role`.
*   **Teachers (`teachers`):** Instructors.
    *   Fields: `id`, `code` (e.g., GV001), `full_name`, `phone`, `email`, `teaching_mode`.
*   **Students (`students`):** Learners.
    *   Fields: `id`, `code` (e.g., HS001), `full_name`, `parent_phone`, `grade`.
*   **Subjects (`subjects`):** Academic disciplines.
    *   Fields: `id`, `name`, `status`.
*   **Classes (`classes`):** Groups of students learning a subject under teachers.
    *   Fields: `id`, `code` (e.g., LH001), `name`, `default_fee`, `status`, `start_date`.

## 2. Timetable & Attendance

*   **Lessons (`lessons`):** Individual scheduled class sessions.
    *   Fields: `id`, `class_id`, `teacher_id`, `subject_id`, `date`, `start_time`, `end_time`, `status`.
    *   *Note: Supports recurring lessons via `series_id`.*
*   **Attendance (`attendance`):** Records of student presence per lesson.
    *   Fields: `id`, `lesson_id`, `student_id`, `status` (present, absent, late, etc.).

## 3. Finance & Tuition

*   **Tuition Invoices (`tuition_invoices`):** Bills generated for students.
    *   Fields: `id`, `student_id`, `class_id`, `period` (e.g., "2026-09"), `total_due`, `total_paid`, `status`.
*   **Tuition Payments (`tuition_payments`):** Receipts of money against an invoice.
    *   Fields: `id`, `invoice_id`, `student_id`, `amount`, `payment_date`.

## 4. System / Utility

*   **Saved Views (`saved_views`):** Stores user preferences for table configurations (columns, filters).
*   **Audit Logs (`audit_logs`):** Tracks changes made to critical records.

## 5. Relationships (Many-to-Many Association Tables)

To handle complex domain rules, several association tables exist:
*   `teacher_subject`: A teacher can teach multiple subjects, and a subject has many teachers.
*   `teacher_grade`: A teacher can teach multiple grades.
*   `class_teacher`: A class can have multiple teachers.
*   `class_subject`: A class can cover multiple subjects.
*   `student_class`: Tracks enrollment history (joined_at, left_at) of students in classes.

## 6. Base Model Characteristics
Most tables inherit from a base model providing:
*   `id`: Integer Primary Key (Auto-increment).
*   `created_at`: Timestamp.
*   `updated_at`: Timestamp.
*   `deleted_at`: Timestamp (Null by default, populated for Soft Delete).
