from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    environment: str = "development"
    public_url: str = "https://localhost"
    cors_origins: str = "https://localhost"  # comma separated allowlist
    database_url: str  # postgresql+asyncpg://...
    redis_url: str
    keycloak_internal_url: str = "http://keycloak:8080/auth"
    keycloak_realm: str = "dealrush"
    oidc_client_id: str = "dealrush-web"
    oidc_client_secret: str
    oidc_audience: str = "dealrush-api"
    keycloak_admin_client_id: str = "dealrush-admin"
    keycloak_admin_client_secret: str
    session_encryption_key: str = Field(min_length=32)  # key material for tokens stored in Redis
    session_ttl_seconds: int = 8 * 3600
    seed_demo_data: bool = False
    negotiation_hours: int = 48

    @property
    def issuer(self) -> str:
        return f"{self.public_url}/auth/realms/{self.keycloak_realm}"

    @property
    def internal_realm_url(self) -> str:
        return f"{self.keycloak_internal_url}/realms/{self.keycloak_realm}"

    @property
    def allowed_origins(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
