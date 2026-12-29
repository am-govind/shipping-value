from functools import lru_cache

from app.core.auth.provider import AuthProvider
from app.core.config import Settings, get_settings


def build_auth_provider(settings: Settings) -> AuthProvider:
    if settings.auth_mode == "dev":
        from app.core.auth.dev import DevAuthProvider

        return DevAuthProvider()
    from app.core.auth.oidc import OIDCAuthProvider

    return OIDCAuthProvider(settings)


@lru_cache
def get_auth_provider() -> AuthProvider:
    return build_auth_provider(get_settings())
