"""
app/config.py — Pydantic BaseSettings for the ML Orchestrator.

All values load from environment variables (or .env file).
Timeouts are stored in milliseconds matching the contract; helper properties
expose seconds for library calls that require float seconds.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Optional

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
        protected_namespaces=(),
    )

    # ── Service ──────────────────────────────────────────────────────────────
    app_env: str = Field(default="development", description="Runtime environment")
    host: str = Field(default="127.0.0.1", description="Bind address")
    port: int = Field(default=8000, description="HTTP port")

    # ── Authentication ────────────────────────────────────────────────────────
    backend_api_key: str = Field(
        default="dev-insecure-key",
        description="Shared secret with Express backend (Authorization: Bearer)",
    )

    # ── Contract ──────────────────────────────────────────────────────────────
    contract_version: str = Field(default="1.0", description="Frozen contract version")
    orchestrator_version: str = Field(
        default="1.0.0", description="Semantic orchestrator build version"
    )

    # ── Timeouts (milliseconds) ───────────────────────────────────────────────
    orchestration_timeout_ms: int = Field(
        default=120_000,
        ge=1,
        description="Global orchestration ceiling in ms (Section 26)",
    )
    cp_sat_max_runtime_ms: int = Field(
        default=90_000,
        ge=1,
        description="CP-SAT solver maximum runtime in ms (Section 26)",
    )

    # ── Idempotency ───────────────────────────────────────────────────────────
    idempotency_ttl_seconds: int = Field(
        default=86_400,
        ge=1,
        description="Cached response TTL in seconds (24 h per contract)",
    )

    # ── Model artifacts directory ─────────────────────────────────────────────
    # Single authoritative path to the directory containing all 15 .pkl files.
    # Defaults to ../models relative to the ml_orchestrator package root,
    # which is d:\SIH 2026\models\ — the byte-identical copy of ml_service/models/.
    # Override with MODEL_DIR env var in production.
    models_dir: Path = Field(
        default=Path(__file__).parent.parent.parent / "models",
        description="Directory containing all 15 ML artifact .pkl files",
    )

    # ── Legacy individual model paths (deprecated — use models_dir) ──────────
    # Kept for backward compatibility; ignored when models_dir is set.
    model_1_path: Optional[Path] = Field(default=None)
    model_2_path: Optional[Path] = Field(default=None)
    model_3_path: Optional[Path] = Field(default=None)
    model_4_path: Optional[Path] = Field(default=None)
    model_5_path: Optional[Path] = Field(default=None)
    model_6_path: Optional[Path] = Field(default=None)

    # ── Derived helpers ───────────────────────────────────────────────────────
    @property
    def orchestration_timeout_s(self) -> float:
        return self.orchestration_timeout_ms / 1000.0

    @property
    def cp_sat_max_runtime_s(self) -> float:
        return self.cp_sat_max_runtime_ms / 1000.0

    @field_validator("contract_version")
    @classmethod
    def _must_be_v1(cls, v: str) -> str:
        if v != "1.0":
            raise ValueError("CONTRACT_VERSION must be '1.0'")
        return v

    @field_validator("port")
    @classmethod
    def _valid_port(cls, v: int) -> int:
        if not (1 <= v <= 65535):
            raise ValueError("PORT must be between 1 and 65535")
        return v


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return a cached singleton Settings instance."""
    return Settings()
