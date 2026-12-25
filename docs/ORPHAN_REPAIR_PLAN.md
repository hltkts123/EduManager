# P7-07 Orphan Data Repair Plan

This document outlines the strategy for resolving the known data quality defects identified in the EduManager v2.0 production database (12 orphan Lessons, 2 orphan LessonStudents).

## 1. Inventory & Context

**Production DB Hash:** `735660508034319B1C503BD8A695298A6647E695BF31F9FEC53C3F1DE51D133E`

An inventory script was run against `backend/edumanager.db` which identified:
*   **12 Orphan Lessons:** Lesson records pointing to `class_id`s that no longer exist in the `classes` table (195, 205, 213, 221, 229, 237, 245, 253, 261, 269, 277, 293).
*   **2 Orphan LessonStudents:** LessonStudent records pointing to `student_id`s that no longer exist in the `students` table (218, 219).

## 2. Analysis of Orphan Data

1.  **State of Orphan Lessons:** All 12 orphan lessons are already soft-deleted (`deleted_at` is set to `2026-09-16 14:52:52` or later).
2.  **Series Membership:** None of the 12 orphan lessons belong to a recurring series (`series_id` is NULL).
3.  **Dependencies:** 
    *   No active records (e.g., `attendance`, `audit_logs`) reference these 12 lessons, with one exception:
    *   The 2 orphan `lesson_students` (IDs 102, 103) reference orphan lesson ID 689.
4.  **Student Memberships:** The orphan `student_id`s (218, 219) have no other remaining data in the system (e.g., `student_classes`, `attendance`, `tuition_invoices`).
5.  **Class Memberships:** The orphan `class_id`s have no other remaining data in the system (e.g., `student_classes`, `class_teachers`).

## 3. Backup Comparison

The missing `class_id`s and `student_id`s were checked against the historical backup (`backend/backups/edumanager_20260918_002905.sqlite`). 

**Result:** The missing records are NOT present in the backup either. This confirms that these are true orphans resulting from an incomplete deletion or data import issue prior to September 18th, rather than a recent accidental deletion.

## 4. Cause & Prevention

**Cause:** The application (`backend/app/database.py`) correctly enforces `PRAGMA foreign_keys=ON`. However, it appears these orphans were created by an external script, a manual database operation (e.g. using a SQLite browser without FK support enabled), or an incomplete data import that hard-deleted the parent records without cascading the deletes to `lessons` and `lesson_students`.

**Prevention:** Since the application strictly enforces FK constraints and `ondelete` behaviors through SQLAlchemy, standard app usage cannot reproduce this error. The safeguard is already in place as long as direct DB manipulation strictly enables `PRAGMA foreign_keys=ON;`.

## 5. Repair Strategy Matrix

Given that the lessons are already soft-deleted and the referenced parent classes/students are unrecoverable, the safest and most complete resolution is a hard deletion of these specific orphan rows.

| Record Type | Count | Violation | Action |
|---|---|---|---|
| `lesson_students` | 2 | Missing `student_id` in `students`, Missing `lesson_id` in `lessons` (once lessons are deleted) | `DELETE FROM lesson_students WHERE id IN (102, 103)` |
| `lessons` | 12 | Missing `class_id` in `classes` | `DELETE FROM lessons WHERE id IN (689, 693, 697, 701, 705, 709, 713, 717, 721, 725, 729, 755)` |

## 6. Repair Simulation Verification

A simulation was run on a disposable copy of the production database (`backend/edumanager_orphan_repair_sim.db`).
*   **Before Repair:** `PRAGMA foreign_key_check;` returned exactly 14 violations (12 on `lessons`, 2 on `lesson_students`).
*   **Action Taken:** Executed the DELETE commands for the specific IDs.
*   **After Repair:** `PRAGMA foreign_key_check;` returned 0 violations.

The repair strategy is verified as safe, direct, and completely resolves the database integrity issues without affecting any valid data.
