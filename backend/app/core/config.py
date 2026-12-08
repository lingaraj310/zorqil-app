from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_DB_PATH = PROJECT_ROOT / "database" / "inventra.db"


class Settings(BaseSettings):
    """Central configuration loaded from .env or environment variables."""

    model_config = SettingsConfigDict(
        env_file=(str(PROJECT_ROOT / ".env"), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    DATABASE_URL: str = f"sqlite:///{DEFAULT_DB_PATH.as_posix()}"
    ENV_MODE: str = "prototype"  # "prototype" | "production"
    JWT_SECRET: str = "inventra-dev-secret-change-in-production-2026"
    DEVICE_API_KEY: str = "inventra-esp32-device-key-2026"
    POS_WEBHOOK_SECRET: str = "inventra-pos-hmac-secret-2026"
    STORE_NAME: str = "Zorqil Apparel Retail"
    STORE_GSTIN: str = "29ABCDE1234F1Z5"
    STORE_STATE: str = "Karnataka"
    CURRENCY_SYMBOL: str = "₹"
    TOKEN_TTL_HOURS: int = 24
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"
    DEVICE_HEARTBEAT_TIMEOUT_SECONDS: int = 300

    @property
    def cors_origin_list(self) -> list[str]:
        origins = [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]
        if self.ENV_MODE.lower() != "production" and "*" not in origins:
            return origins
        return origins


settings = Settings()

