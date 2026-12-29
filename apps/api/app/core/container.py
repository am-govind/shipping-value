"""Explicit application container wiring infrastructure adapters at startup."""

import uuid
from collections.abc import Callable
from dataclasses import dataclass

from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.auth import build_auth_provider
from app.core.auth.provider import AuthProvider
from app.core.config import Settings, get_settings
from app.core.db import build_engine, build_session_factory
from app.core.jobs import dispatch as default_job_dispatcher
from app.core.storage import ObjectStorage, build_storage


@dataclass
class AppContainer:
    settings: Settings
    engine: Engine
    session_factory: sessionmaker[Session]
    storage: ObjectStorage
    auth_provider: AuthProvider
    job_dispatcher: Callable[[uuid.UUID], None]


def build_container(
    settings: Settings | None = None,
    *,
    engine: Engine | None = None,
    session_factory: sessionmaker[Session] | None = None,
    storage: ObjectStorage | None = None,
    auth_provider: AuthProvider | None = None,
    job_dispatcher: Callable[[uuid.UUID], None] | None = None,
) -> AppContainer:
    resolved_settings = settings or get_settings()
    resolved_engine = engine or build_engine(resolved_settings)
    resolved_factory = session_factory or build_session_factory(resolved_engine)
    return AppContainer(
        settings=resolved_settings,
        engine=resolved_engine,
        session_factory=resolved_factory,
        storage=storage or build_storage(resolved_settings),
        auth_provider=auth_provider or build_auth_provider(resolved_settings),
        job_dispatcher=job_dispatcher or default_job_dispatcher,
    )
