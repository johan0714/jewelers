from functools import lru_cache
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_env: str = "development"
    app_name: str = "Jewelry Inventory API"
    database_url: str = "postgresql+psycopg://jewelry_user:jewelry_pass@localhost:5432/jewelry_inventory"

    jwt_secret_key: str = ""
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60
    offline_session_expire_days: int = 7

    cors_origins: str = "http://localhost:5173,http://localhost:4173"

    storage_backend: str = "local"  # "local" | "s3"
    local_storage_path: str = "./local_storage/photos"
    s3_endpoint_url: str = ""
    s3_region: str = "us-east-1"
    s3_bucket_name: str = "jewelry-photos-private"
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""

    bootstrap_admin_username: str = ""
    bootstrap_admin_email: str = ""
    bootstrap_admin_full_name: str = "Administrador Principal"
    bootstrap_admin_password: str = ""

    max_photos_per_item: int = 5
    max_photo_size_bytes: int = 5 * 1024 * 1024  # 5 MB safety ceiling

    # Backups configuration (never store encryption key in code)
    backup_encryption_key: str = ""
    backup_retention_days: int = 30
    backup_local_target_dir: str = "./external_backups"
    backup_config_file: str = "./backup_config.json"
    backup_alert_webhook_url: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @field_validator("jwt_secret_key")
    @classmethod
    def validate_secret(cls, value: str) -> str:
        return value.strip()

    def require_jwt_secret(self) -> str:
        if not self.jwt_secret_key or self.jwt_secret_key.startswith("CHANGE_ME"):
            if self.app_env == "production":
                raise RuntimeError("JWT_SECRET_KEY must be configured via environment variable in production.")
            # Ephemeral per-process dev secret when running tests/dev without .env
            import secrets
            self.jwt_secret_key = secrets.token_urlsafe(48)
        return self.jwt_secret_key


@lru_cache
def get_settings() -> Settings:
    return Settings()
