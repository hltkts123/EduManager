"""
Migration: add_outlook_token_table_and_lesson_columns.py
Tạo bảng microsoft_oauth_token và thêm 2 cột mới vào bảng lessons.

Chạy: python migrations/add_outlook_token.py
"""
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import text, inspect
from app.database import engine, Base
from app.models.microsoft_token import MicrosoftOAuthToken
from app.models.lesson import Lesson


def run_migration():
    inspector = inspect(engine)
    existing_tables = inspector.get_table_names()

    # 1. Tạo bảng microsoft_oauth_token nếu chưa có
    if "microsoft_oauth_token" not in existing_tables:
        print("[migration] Tạo bảng microsoft_oauth_token...")
        MicrosoftOAuthToken.__table__.create(bind=engine)
        print("[migration] ✅ Đã tạo bảng microsoft_oauth_token")
    else:
        print("[migration] ℹ️  Bảng microsoft_oauth_token đã tồn tại, bỏ qua.")

    # 2. Thêm cột outlook_sync_error vào bảng lessons nếu chưa có
    with engine.connect() as conn:
        lesson_columns = {col["name"] for col in inspector.get_columns("lessons")}

        if "outlook_sync_error" not in lesson_columns:
            print("[migration] Thêm cột outlook_sync_error vào bảng lessons...")
            conn.execute(text("ALTER TABLE lessons ADD COLUMN outlook_sync_error VARCHAR"))
            conn.commit()
            print("[migration] ✅ Đã thêm cột outlook_sync_error")
        else:
            print("[migration] ℹ️  Cột outlook_sync_error đã tồn tại, bỏ qua.")

        if "external_updated_at" not in lesson_columns:
            print("[migration] Thêm cột external_updated_at vào bảng lessons...")
            conn.execute(text("ALTER TABLE lessons ADD COLUMN external_updated_at DATETIME"))
            conn.commit()
            print("[migration] ✅ Đã thêm cột external_updated_at")
        else:
            print("[migration] ℹ️  Cột external_updated_at đã tồn tại, bỏ qua.")

    # 3. Reset fake outlook_event_id (mock UUID từ code cũ)
    with engine.connect() as conn:
        result = conn.execute(
            text("SELECT COUNT(*) FROM lessons WHERE outlook_event_id LIKE 'ms_evt_%'")
        )
        fake_count = result.scalar()
        if fake_count and fake_count > 0:
            print(f"[migration] Tìm thấy {fake_count} lesson có outlook_event_id giả (ms_evt_*)")
            print("[migration] Reset outlook_event_id và outlook_sync_status về NULL...")
            conn.execute(text(
                "UPDATE lessons SET outlook_event_id = NULL, outlook_sync_status = NULL, "
                "outlook_last_sync = NULL "
                "WHERE outlook_event_id LIKE 'ms_evt_%'"
            ))
            conn.commit()
            print(f"[migration] ✅ Đã reset {fake_count} bản ghi giả")
        else:
            print("[migration] ℹ️  Không tìm thấy outlook_event_id giả cần reset.")

    # 4. Xóa lesson giả được tạo bởi mock sync "Outlook → EduManager"
    with engine.connect() as conn:
        result = conn.execute(
            text("SELECT COUNT(*) FROM lessons WHERE outlook_event_id = 'ms_ext_conf_001'")
        )
        fake_lesson_count = result.scalar()
        if fake_lesson_count and fake_lesson_count > 0:
            print(f"[migration] Tìm thấy {fake_lesson_count} lesson giả từ mock 2-way sync (ms_ext_conf_001)")
            conn.execute(text(
                "DELETE FROM lessons WHERE outlook_event_id = 'ms_ext_conf_001'"
            ))
            conn.commit()
            print(f"[migration] ✅ Đã xóa {fake_lesson_count} lesson giả")
        else:
            print("[migration] ℹ️  Không tìm thấy lesson giả cần xóa.")

    print("\n[migration] 🎉 Migration hoàn tất!")


if __name__ == "__main__":
    run_migration()
