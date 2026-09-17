"""
app/orchestrator/dependencies.py — Component DAG & readiness validator.

Defines the 8-component dependency graph and validates that all required
components are READY before an orchestration run starts.

Dependency order (topological):
  ORCHESTRATOR → MODEL_1 → MODEL_2 → MODEL_3
                         → MODEL_4
                         → MODEL_5 → MODEL_6 → CP_SAT
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Dict, List

from app.api.schemas.common import ComponentName, ComponentStatus

logger = logging.getLogger(__name__)


@dataclass
class ComponentNode:
    name: ComponentName
    depends_on: List[ComponentName] = field(default_factory=list)


# ── Component graph ────────────────────────────────────────────────────────────

COMPONENT_GRAPH: List[ComponentNode] = [
    ComponentNode(ComponentName.ORCHESTRATOR, depends_on=[]),
    ComponentNode(ComponentName.MODEL_1, depends_on=[ComponentName.ORCHESTRATOR]),
    ComponentNode(ComponentName.MODEL_2, depends_on=[ComponentName.MODEL_1]),
    ComponentNode(ComponentName.MODEL_3, depends_on=[ComponentName.MODEL_1]),
    ComponentNode(ComponentName.MODEL_4, depends_on=[ComponentName.MODEL_1]),
    ComponentNode(ComponentName.MODEL_5, depends_on=[ComponentName.MODEL_1]),
    ComponentNode(ComponentName.MODEL_6, depends_on=[ComponentName.MODEL_5]),
    ComponentNode(ComponentName.CP_SAT,  depends_on=[
        ComponentName.MODEL_2,
        ComponentName.MODEL_3,
        ComponentName.MODEL_4,
        ComponentName.MODEL_5,
        ComponentName.MODEL_6,
    ]),
]

# Topological execution order derived from the graph
EXECUTION_ORDER: List[ComponentName] = [
    ComponentName.MODEL_1,
    ComponentName.MODEL_2,
    ComponentName.MODEL_3,
    ComponentName.MODEL_4,
    ComponentName.MODEL_5,
    ComponentName.MODEL_6,
    ComponentName.CP_SAT,
]


def get_execution_order() -> List[ComponentName]:
    """Return the ordered list of pipeline components to execute."""
    return list(EXECUTION_ORDER)


def validate_component_readiness(
    statuses: Dict[ComponentName, ComponentStatus],
) -> None:
    """
    Check that all 8 components are READY.
    Raises ModelNotReadyError for the first unready component found.
    """
    from app.exceptions import ModelNotReadyError

    for node in COMPONENT_GRAPH:
        status = statuses.get(node.name, ComponentStatus.NOT_READY)
        if status != ComponentStatus.READY:
            logger.warning(
                "Component %s is %s — cannot proceed with orchestration",
                node.name,
                status,
            )
            raise ModelNotReadyError(node.name.value)

    logger.debug("All 8 components are READY — proceeding with orchestration")
