import os
import sys
import sqlalchemy as sa
from logging.config import fileConfig

from alembic import context

# Ensure backend root is on sys.path
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

if "ALEMBIC_DB_URL" in os.environ and "DATABASE_URL" not in os.environ:
    os.environ["DATABASE_URL"] = os.environ["ALEMBIC_DB_URL"]

from app.config import settings
from app.database import Base, engine
import app.models  # noqa: F401 - ensure all models are registered with Base.metadata

# this is the Alembic Config object, which provides
# access to the values within the .ini file in use.
config = context.config

# Interpret the config file for Python logging.
if config.config_file_name is not None and config.attributes.get("configure_logger", True):
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode."""
    url = settings.DATABASE_URL
    is_sqlite = url.startswith("sqlite")

    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        render_as_batch=is_sqlite,
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode."""
    provided_connection = config.attributes.get("connection")
    if provided_connection is not None:
        context.configure(
            connection=provided_connection,
            target_metadata=target_metadata,
            render_as_batch=provided_connection.dialect.name == "sqlite",
        )
        with context.begin_transaction():
            context.run_migrations()
        return

    url = os.environ.get("ALEMBIC_DB_URL", settings.DATABASE_URL)
    created_engine = sa.create_engine(url) if "ALEMBIC_DB_URL" in os.environ else None
    connectable = created_engine if created_engine is not None else engine
    is_sqlite = url.startswith("sqlite")

    try:
        with connectable.connect() as connection:
            context.configure(
                connection=connection,
                target_metadata=target_metadata,
                render_as_batch=is_sqlite,
            )

            with context.begin_transaction():
                context.run_migrations()
            connection.commit()
    finally:
        if created_engine is not None:
            created_engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
