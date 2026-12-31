from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_LOCALHOST_PREFIXES = ("http://localhost", "http://127.0.0.1", "http://0.0.0.0")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="", env_file=".env", extra="ignore")

    env: Literal["development", "staging", "production"] = Field(
        default="development", validation_alias="APP_ENV"
    )

    # --- Database -------------------------------------------------------
    # Runtime services (api, worker) connect via the *pooled* URL.
    # Alembic / one-off CLI commands that require DDL transactions use the
    # *direct* URL (bypasses PgBouncer / Layerbase transaction-mode pooler).
    database_url: str = "sqlite:///./landcrm.db"
    database_url_direct: str | None = None

    # Connection-pool tuning (SQLAlchemy QueuePool).
    # Recommended budgets within a 20-connection Layerbase free-tier DB:
    #   API:    pool_size=5, max_overflow=5   → up to 10 connections
    #   Worker: pool_size=2, max_overflow=3   → up to  5 connections
    db_pool_size: int = 5
    db_max_overflow: int = 5
    db_pool_timeout: int = 30  # seconds to wait before raising OperationalError

    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:5173"])
    public_api_url: str = "http://localhost:8000"
    web_app_url: str = "http://localhost:5173"
    brevo_api_key: SecretStr | None = None
    brevo_from_email: str | None = None
    resend_api_key: SecretStr | None = None
    resend_from_email: str | None = None
    email_provider: Literal["auto", "resend", "brevo"] = "auto"

    auth_mode: Literal["oidc", "dev"] = "oidc"
    oidc_issuer: str = "http://localhost:8080/realms/landcrm"
    oidc_audience: str = "landcrm-api"
    oidc_web_client_id: str = "landcrm-web"
    oidc_web_client_secret: str = ""
    oidc_mobile_client_id: str = "landcrm-mobile"
    oidc_claim_namespace: str = "https://landforge.app/"
    oidc_jwks_cache_seconds: int = 3600
    oidc_scopes: str = "openid profile email offline_access"

    session_secret: str = "change-me"
    session_cookie_name: str = "landcrm_session"
    session_cookie_secure: bool = False
    session_ttl_seconds: int = 60 * 60 * 12

    storage_backend: Literal["local", "s3"] = "local"
    storage_local_root: str = "./.storage"
    s3_endpoint_url: str | None = None
    s3_bucket: str = "landcrm-documents"
    s3_access_key: str | None = None
    s3_secret_key: str | None = None
    s3_region: str = "us-east-1"
    presigned_url_ttl_seconds: int = 300
    max_upload_bytes: int = 200 * 1024 * 1024

    queue_backend: Literal["inline", "redis"] = "inline"
    redis_url: str = "redis://localhost:6379/0"

    map_provider: Literal["none", "osm"] = "none"
    overpass_url: str = "https://overpass-api.de/api/interpreter"
    nominatim_url: str = "https://nominatim.openstreetmap.org"
    map_user_agent: str = "landcrm/0.1"

    rate_limit_per_minute: int = 300
    document_expiry_reminder_days: int = 30
    default_currency: str = "INR"

    @model_validator(mode="after")
    def _guard_production(self) -> "Settings":
        if self.env == "production":
            if self.auth_mode == "dev":
                raise ValueError("Dev auth mode is not allowed in production")
            if self.session_secret in ("", "change-me"):
                raise ValueError("A strong SESSION_SECRET is required in production")
            if not self.session_cookie_secure:
                raise ValueError("Session cookies must be secure in production")
        return self

    @model_validator(mode="after")
    def _guard_staging_public(self) -> "Settings":
        """Prevent weak defaults when the staging (latest) stack is reachable over public HTTPS.

        The production guard already covers APP_ENV=production.  For
        APP_ENV=staging running on a real preprod hostname we apply the same
        session-secret and secure-cookie rules so the "latest" environment cannot
        accidentally run with insecure settings on the internet.
        """
        if self.env != "staging":
            return self
        is_public = not any(self.public_api_url.startswith(p) for p in _LOCALHOST_PREFIXES)
        if not is_public:
            return self
        if self.auth_mode == "dev":
            raise ValueError(
                "Dev auth mode is not allowed when staging is exposed on a public URL"
            )
        if self.session_secret in ("", "change-me"):
            raise ValueError(
                "A strong SESSION_SECRET is required for staging on a public URL"
            )
        if not self.session_cookie_secure:
            raise ValueError(
                "Session cookies must be secure when staging is exposed on a public URL"
            )
        return self

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")


@lru_cache
def get_settings() -> Settings:
    return Settings()
