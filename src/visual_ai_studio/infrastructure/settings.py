from __future__ import annotations

import contextlib
from pathlib import Path
from tempfile import NamedTemporaryFile

import keyring
from platformdirs import (
    user_config_dir,
    user_data_dir,
)
from pydantic import (
    BaseModel,
    Field,
    HttpUrl,
    field_validator,
)

SERVICE_NAME = "Visual AI Studio"
SECRET_ACCOUNT = "webhook-secret"
DEFAULT_AUTH_HEADER = "X-Visual-AI-Token"


class AppSettings(BaseModel):
    webhook_url: HttpUrl | None = None
    auth_header_name: str = DEFAULT_AUTH_HEADER

    timeout_seconds: float = Field(
        default=300.0,
        ge=1.0,
        le=300.0,
    )

    projects_dir: Path = Field(
        default_factory=lambda: (
            Path(
                user_data_dir(
                    "Visual AI Studio",
                    "Visual AI Studio",
                )
            )
            / "projects"
        )
    )

    agent_url: HttpUrl | None = None
    life_editor_url: HttpUrl | None = None

    @field_validator("life_editor_url")
    @classmethod
    def validate_life_editor_url(cls, value: HttpUrl | None) -> HttpUrl | None:
        if value and (value.username is not None or value.password is not None):
            raise ValueError("L’URL Life Editor doit être renseignée sans identifiants.")
        return value

    max_file_size_mb: int = Field(
        default=50,
        ge=1,
        le=500,
    )


class SettingsStore:
    def __init__(
        self,
        path: Path | None = None,
    ) -> None:
        self.path = path or (
            Path(
                user_config_dir(
                    "Visual AI Studio",
                    "Visual AI Studio",
                )
            )
            / "settings.json"
        )

    def load(self) -> AppSettings:
        if not self.path.exists():
            return AppSettings()

        return AppSettings.model_validate_json(self.path.read_text(encoding="utf-8"))

    def save(
        self,
        settings: AppSettings,
    ) -> None:
        self._write(self.path, settings.model_dump_json(indent=2))

    @staticmethod
    def _write(path: Path, content: str) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = None
        try:
            with NamedTemporaryFile(
                mode="w", encoding="utf-8", dir=path.parent, delete=False
            ) as stream:
                temporary = Path(stream.name)
                stream.write(content)
            temporary.replace(path)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)

    @property
    def secret_path(self) -> Path:
        """Fallback secret file used when the container has no keyring."""
        return self.path.with_name(".webhook-secret")

    def get_secret(self) -> str:
        try:
            secret = keyring.get_password(SERVICE_NAME, SECRET_ACCOUNT) or ""
        except Exception:
            secret = ""
        if secret:
            return secret

        try:
            return self.secret_path.read_text(encoding="utf-8").strip()
        except (OSError, UnicodeError):
            return ""

    def set_secret(self, secret: str) -> None:
        secret = secret.strip()
        if secret:
            self._write(self.secret_path, secret)
            with contextlib.suppress(Exception):
                keyring.set_password(SERVICE_NAME, SECRET_ACCOUNT, secret)
            return

        with contextlib.suppress(Exception):
            keyring.delete_password(SERVICE_NAME, SECRET_ACCOUNT)
        with contextlib.suppress(FileNotFoundError):
            self.secret_path.unlink()
