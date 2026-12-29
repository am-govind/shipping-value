import uuid
from collections.abc import Iterator
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import JSON, DateTime, ForeignKey, Numeric, String, Uuid, create_engine, event
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, declared_attr, mapped_column, sessionmaker

from functools import lru_cache

from sqlalchemy.engine import Engine

from app.core.config import Settings, get_settings

JSONType = JSON().with_variant(JSONB(), "postgresql")
MoneyType = Numeric(18, 2, asdecimal=True)
MeasureType = Numeric(20, 6, asdecimal=True)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    type_annotation_map = {
        dict: JSONType,
        list: JSONType,
        Decimal: MoneyType,
        datetime: DateTime(timezone=True),
    }


class IdMixin:
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(default=utcnow, onupdate=utcnow)


class TenantScopedMixin:
    """Every tenant-owned record carries a tenant boundary."""

    @declared_attr
    def tenant_id(cls) -> Mapped[uuid.UUID]:
        return mapped_column(Uuid, ForeignKey("tenants.id"), index=True, nullable=False)


class ActorMixin:
    @declared_attr
    def created_by_id(cls) -> Mapped[uuid.UUID | None]:
        return mapped_column(Uuid, ForeignKey("users.id"), nullable=True)


def uuid_fk(target: str, *, nullable: bool = True, index: bool = True, ondelete: str | None = None):
    return mapped_column(Uuid, ForeignKey(target, ondelete=ondelete), nullable=nullable, index=index)


def short_str(length: int = 255):
    return String(length)


def build_engine(settings: Settings | None = None) -> Engine:
    resolved = settings or get_settings()
    connect_args = {"check_same_thread": False} if resolved.is_sqlite else {}
    if resolved.is_sqlite:
        # SQLite does not support a connection pool; use StaticPool to avoid
        # multi-thread access issues in tests and local development.
        from sqlalchemy.pool import StaticPool

        eng = create_engine(
            resolved.database_url,
            connect_args=connect_args,
            poolclass=StaticPool,
            pool_pre_ping=True,
            future=True,
        )

        @event.listens_for(eng, "connect")
        def _sqlite_fk_on(dbapi_conn, _):  # pragma: no cover - driver hook
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA foreign_keys=ON")
            cur.close()

        return eng

    # PostgreSQL: honour per-service pool budgets set via environment variables.
    # Layerbase free-tier cap is 20 connections per database.
    # Recommended split: api pool_size=5/max_overflow=5, worker pool_size=2/max_overflow=3.
    return create_engine(
        resolved.database_url,
        pool_pre_ping=True,
        future=True,
        pool_size=resolved.db_pool_size,
        max_overflow=resolved.db_max_overflow,
        pool_timeout=resolved.db_pool_timeout,
    )


def build_session_factory(target_engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(bind=target_engine, autoflush=False, expire_on_commit=False, class_=Session)


@lru_cache
def _default_engine() -> Engine:
    return build_engine()


@lru_cache
def _default_session_factory() -> sessionmaker[Session]:
    return build_session_factory(_default_engine())


def __getattr__(name: str):
    if name == "engine":
        return _default_engine()
    if name == "SessionLocal":
        return _default_session_factory()
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


def get_session() -> Iterator[Session]:
    session = _default_session_factory()()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def apply_tenant_guc(session: Session, tenant_id: uuid.UUID | None) -> None:
    """Sets the PostgreSQL row-level-security tenant variable for the current transaction."""
    if session.bind is None or session.bind.dialect.name != "postgresql" or tenant_id is None:
        return
    from sqlalchemy import text

    session.execute(text("SELECT set_config('app.tenant_id', :tid, true)"), {"tid": str(tenant_id)})
