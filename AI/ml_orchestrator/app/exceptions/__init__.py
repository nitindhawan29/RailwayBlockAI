"""app/exceptions/__init__.py — Domain exception classes."""

from __future__ import annotations


class OrchestratorBaseError(Exception):
    """Base for all orchestrator domain errors."""


class AuthenticationError(OrchestratorBaseError):
    """Raised when the Bearer token is missing or invalid."""


class IdempotencyConflict(OrchestratorBaseError):
    """Raised when the same requestId is currently being processed."""
    def __init__(self, request_id: str) -> None:
        self.request_id = request_id
        super().__init__(f"requestId {request_id!r} is already in progress")


class RequestIdConflict(OrchestratorBaseError):
    """Raised when the same requestId arrives with a different payload digest."""
    def __init__(self, request_id: str) -> None:
        self.request_id = request_id
        super().__init__(f"requestId {request_id!r} conflicts with a different digest")


class ModelNotReadyError(OrchestratorBaseError):
    """Raised when a required model is not loaded/ready."""
    def __init__(self, model_name: str) -> None:
        self.model_name = model_name
        super().__init__(f"Model {model_name!r} is not ready")


class ModelExecutionError(OrchestratorBaseError):
    """Raised when a model's predict() call fails at runtime."""
    def __init__(self, model_name: str, detail: str = "") -> None:
        self.model_name = model_name
        self.detail = detail
        super().__init__(f"Model {model_name!r} execution failed: {detail}")


class OptimizerError(OrchestratorBaseError):
    """Raised when CP-SAT encounters a technical failure (not infeasibility)."""
    def __init__(self, detail: str = "") -> None:
        self.detail = detail
        super().__init__(f"CP-SAT optimizer failed: {detail}")


class DependencyFailedError(OrchestratorBaseError):
    """Raised when a required internal dependency is unavailable."""
    def __init__(self, component: str) -> None:
        self.component = component
        super().__init__(f"Required dependency '{component}' is unavailable")
