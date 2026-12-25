import os
import sys
import subprocess

def main():
    if len(sys.argv) < 2:
        print("Usage: python qa_migrate.py [upgrade|downgrade] [revision]")
        sys.exit(1)
        
    cmd = sys.argv[1:]
    
    db_url = os.environ.get("DATABASE_URL", "")
    
    # Safely guard
    # Ensure it's run via python so the sys.path is correct
    sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '../backend')))
    from app.utils.db_safety import assert_test_database
    
    try:
        assert_test_database(db_url, context="migration")
    except RuntimeError as e:
        print(f"\n{e}")
        print("Hint: You must explicitly provide a safe DATABASE_URL, e.g. DATABASE_URL=sqlite:///./edumanager_migration.db")
        sys.exit(1)
        
    print(f"Running Alembic migration on safe database: {db_url}")
    alembic_cmd = ["alembic"] + cmd
    subprocess.run(alembic_cmd, cwd="backend", check=True)

if __name__ == "__main__":
    main()
