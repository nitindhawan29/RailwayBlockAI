"""
app/api/schemas/common.py — Shared enums, validators, and type aliases.

All enums are str-based so they serialize cleanly to JSON strings.
RFC 3339 validation helpers are used by both request and response schemas.
"""

from __future__ import annotations

import re
from enum import Enum


# ── Domain enums (Section 18 / DB enums) ────────────────────────────────────

class Department(str, Enum):
    ENGINEERING = "ENGINEERING"
    ST = "ST"
    TRD = "TRD"


class DefectSeverity(str, Enum):
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


class Direction(str, Enum):
    UP = "UP"
    DN = "DN"


class ResourceType(str, Enum):
    MAINTENANCE_CREW = "MAINTENANCE_CREW"
    TAMPING_MACHINE = "TAMPING_MACHINE"
    BCM = "BCM"
    TOWER_WAGON = "TOWER_WAGON"


class ResourceStatus(str, Enum):
    AVAILABLE = "AVAILABLE"
    IN_USE = "IN_USE"
    UNDER_MAINTENANCE = "UNDER_MAINTENANCE"
    OUT_OF_SERVICE = "OUT_OF_SERVICE"


# ── Response enums (Section 20) ───────────────────────────────────────────────

class PlanStatus(str, Enum):
    SUCCESS = "SUCCESS"
    NO_FEASIBLE_SOLUTION = "NO_FEASIBLE_SOLUTION"


class ComponentName(str, Enum):
    ORCHESTRATOR = "ORCHESTRATOR"
    MODEL_1 = "MODEL_1"
    MODEL_2 = "MODEL_2"
    MODEL_3 = "MODEL_3"
    MODEL_4 = "MODEL_4"
    MODEL_5 = "MODEL_5"
    MODEL_6 = "MODEL_6"
    CP_SAT = "CP_SAT"


class ComponentStatus(str, Enum):
    READY = "READY"
    NOT_READY = "NOT_READY"
    DEGRADED = "DEGRADED"


class PipelineComponentStatus(str, Enum):
    SUCCEEDED = "SUCCEEDED"
    FAILED = "FAILED"
    SKIPPED = "SKIPPED"


class ResourceRole(str, Enum):
    CREW = "CREW"
    MACHINE = "MACHINE"
    TOWER_WAGON = "TOWER_WAGON"


class UnscheduledReasonCode(str, Enum):
    NO_WINDOW = "NO_WINDOW"
    RESOURCE_UNAVAILABLE = "RESOURCE_UNAVAILABLE"
    TRAFFIC_CONFLICT = "TRAFFIC_CONFLICT"
    DEPENDENCY_CONFLICT = "DEPENDENCY_CONFLICT"
    CONSTRAINT_CONFLICT = "CONSTRAINT_CONFLICT"


class OptimizerStatus(str, Enum):
    OPTIMAL = "OPTIMAL"
    FEASIBLE = "FEASIBLE"
    INFEASIBLE = "INFEASIBLE"
    UNKNOWN = "UNKNOWN"


class WarningCode(str, Enum):
    DATA_QUALITY = "DATA_QUALITY"
    RESOURCE_SHORTAGE = "RESOURCE_SHORTAGE"
    TRAFFIC_CONFLICT = "TRAFFIC_CONFLICT"
    FALLBACK_USED = "FALLBACK_USED"


# ── RFC 3339 validation ───────────────────────────────────────────────────────

# Accepts both Z suffix and ±HH:MM offset, with optional sub-seconds.
_RFC3339_RE = re.compile(
    r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}"  # date + time
    r"(\.\d+)?"                                  # optional fractional seconds
    r"(Z|[+-]\d{2}:\d{2})$",                    # mandatory offset or Z
    re.ASCII,
)


def validate_rfc3339(value: str, field_name: str = "timestamp") -> str:
    """Raise ValueError if *value* is not a valid RFC 3339 timestamp with offset."""
    if not isinstance(value, str) or not _RFC3339_RE.match(value):
        raise ValueError(
            f"{field_name} must be an RFC 3339 timestamp with timezone offset "
            f"(e.g. '2026-09-01T03:30:00.000Z' or '2026-09-01T08:30:00+05:30'), "
            f"got: {value!r}"
        )
    return value
