from collections.abc import Generator
from decimal import Decimal
from pathlib import Path

from sqlalchemy import Boolean, DateTime, Float, Integer, Numeric, create_engine, event, inspect, text
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import settings

def normalize_database_url(raw_url: str) -> str:
    """Normalize Railway/Heroku postgres:// or postgresql:// URLs to psycopg v3 driver."""
    if raw_url.startswith("postgres://"):
        return "postgresql+psycopg://" + raw_url[len("postgres://") :]
    if raw_url.startswith("postgresql://"):
        return "postgresql+psycopg://" + raw_url[len("postgresql://") :]
    return raw_url


raw_db_url = normalize_database_url(settings.DATABASE_URL)

is_sqlite = raw_db_url.startswith("sqlite")
if is_sqlite:
    db_file = make_url(raw_db_url).database
    if db_file and db_file != ":memory:":
        Path(db_file).expanduser().resolve().parent.mkdir(parents=True, exist_ok=True)
connect_args = {"check_same_thread": False} if is_sqlite else {}

engine = create_engine(
    raw_db_url,
    connect_args=connect_args,
    pool_pre_ping=True,
    future=True,
)

if is_sqlite:
    @event.listens_for(engine, "connect")
    def _configure_sqlite(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.close()


SessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False, class_=Session)


class Base(DeclarativeBase):
    """SQLAlchemy Declarative Base for all INVENTRA models."""


def _default_sql_for_column(col) -> str | None:
    """Resolve a portable SQL DEFAULT literal for non-nullable legacy column additions."""
    val = None
    if col.server_default is not None and getattr(col.server_default, "arg", None) is not None:
        raw_srv = col.server_default.arg
        if isinstance(raw_srv, str):
            val = raw_srv.strip("'\"")
    if val is None and col.default is not None and getattr(col.default, "arg", None) is not None:
        if not callable(col.default.arg):
            val = col.default.arg

    if isinstance(col.type, Boolean):
        truthy = str(val).lower() in {"1", "true", "t", "yes"} if val is not None else False
        return "TRUE" if truthy else "FALSE"
    if isinstance(col.type, (Integer, Numeric, Float)):
        if val is None:
            return "0"
        if isinstance(val, Decimal):
            return str(val)
        return str(val)
    if isinstance(col.type, DateTime):
        return "CURRENT_TIMESTAMP"

    text_val = str(val) if val is not None else ""
    escaped = text_val.replace("'", "''")
    return f"'{escaped}'"


def ensure_schema_compatibility(target_engine: Engine) -> list[str]:
    """Add missing ORM columns onto existing PostgreSQL/SQLite tables without dropping data."""
    inspector = inspect(target_engine)
    existing_tables = set(inspector.get_table_names())
    preparer = target_engine.dialect.identifier_preparer
    added: list[str] = []

    for table in Base.metadata.sorted_tables:
        if table.name not in existing_tables:
            continue
        existing_cols = {c["name"] for c in inspector.get_columns(table.name)}
        quoted_table = preparer.quote(table.name)

        for col in table.columns:
            if col.name in existing_cols:
                continue
            col_type = col.type.compile(dialect=target_engine.dialect)
            quoted_col = preparer.quote(col.name)
            if col.nullable:
                ddl = f"ALTER TABLE {quoted_table} ADD COLUMN {quoted_col} {col_type}"
            else:
                default_sql = _default_sql_for_column(col)
                ddl = f"ALTER TABLE {quoted_table} ADD COLUMN {quoted_col} {col_type} NOT NULL DEFAULT {default_sql}"

            with target_engine.begin() as conn:
                conn.execute(text(ddl))
            added.append(f"{table.name}.{col.name}")

    return added


def get_db() -> Generator[Session, None, None]:
    """Yield a scoped SQLAlchemy session per request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

