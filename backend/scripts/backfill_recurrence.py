import os
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database import SessionLocal
from app.models.lesson import Lesson

def backfill_recurrence_rules():
    db = SessionLocal()
    try:
        lessons_with_series = db.query(Lesson).filter(
            Lesson.series_id.isnot(None),
            Lesson.deleted_at.is_(None)
        ).all()

        # Group by series_id
        series_map = {}
        for l in lessons_with_series:
            series_map.setdefault(l.series_id, []).append(l)

        updated_count = 0
        for series_id, s_lessons in series_map.items():
            rule = s_lessons[0].recurrence_rule or "weekly:1"
            parts = rule.split(":")
            # If only 2 parts (missing repeat_days)
            if len(parts) < 3 or not parts[2]:
                # Compute distinct weekdays from dates
                days_set = set()
                for l in s_lessons:
                    # In python: date.weekday(): 0=Mon, 1=Tue, 2=Wed, 3=Thu, 4=Fri, 5=Sat, 6=Sun
                    # In JS/App format: 1=Mon, 2=Tue, ..., 6=Sat, 0=Sun (or 7)
                    py_w = l.date.weekday()
                    app_w = 0 if py_w == 6 else (py_w + 1)
                    days_set.add(app_w)

                sorted_days = sorted(list(days_set))
                days_str = ",".join(map(str, sorted_days)) if sorted_days else "1"
                new_rule = f"{parts[0]}:{parts[1] if len(parts) > 1 else '1'}:{days_str}"

                for l in s_lessons:
                    l.recurrence_rule = new_rule
                updated_count += len(s_lessons)

        db.commit()
        print(f"Backfill complete: Updated {updated_count} lessons across {len(series_map)} recurring series.")
    finally:
        db.close()

if __name__ == "__main__":
    backfill_recurrence_rules()
