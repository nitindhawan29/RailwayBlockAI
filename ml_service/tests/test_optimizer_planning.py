import asyncio
from datetime import datetime, timedelta, timezone

import pytest

from ml_service.main import optimize_plan
from ml_service.optimizer.planner import run_planning_request
from ml_service.optimizer.schemas import PlanningRequest, SolverStatus


START = datetime(2095, 1, 1, tzinfo=timezone.utc)


def task(
    task_id: str,
    *,
    section: str = "SEC_A",
    department: str = "ENGINEERING",
    duration: int = 60,
    priority: float = 50,
    risk: float = 0.2,
):
    return {
        "taskId": task_id,
        "sectionId": section,
        "department": department,
        "workType": "Stage 16 test",
        "priorityScore": priority,
        "failureRisk": risk,
        "requestedDurationMin": duration,
        "predictedDurationMin": duration,
        "overrunProbability": 0,
        "earliestStart": START.isoformat(),
        "latestFinish": (START + timedelta(hours=2)).isoformat(),
        "trafficBlockRequired": False,
    }


def request(tasks, **overrides):
    payload = {
        "runId": "RUN_STAGE16",
        "planningHorizon": {
            "start": START.isoformat(),
            "end": (START + timedelta(hours=2)).isoformat(),
        },
        "strategy": "BALANCED",
        "maxSolverTimeSeconds": 5,
        "tasks": tasks,
        "candidateWindows": [],
        "useCandidateWindows": False,
        "availableResources": [],
        "trainMovements": [],
        "freightForecasts": [],
        "fixedBlocks": [],
    }
    payload.update(overrides)
    return PlanningRequest.model_validate(payload)


def test_three_departments_can_share_one_coordinated_block():
    tasks = [
        task("TMS_A", department="ENGINEERING", duration=60),
        task("SMMS_B", department="ST", duration=45),
        task("TDMS_C", department="TRD", duration=30),
    ]
    result = run_planning_request(request(tasks))
    assert result.solver_status is SolverStatus.OPTIMAL
    assert len(result.blocks) == 1
    assert set(result.blocks[0].task_ids) == {"TMS_A", "SMMS_B", "TDMS_C"}
    assert result.blocks[0].reserved_duration_min == 60


def test_global_resource_choice_preserves_scarce_tower_wagon():
    tasks = [
        {**task("A", section="SEC_A"), "towerWagonRequired": True},
        {**task("B", section="SEC_B", department="ST"), "towerWagonRequired": True},
    ]
    resources = [
        {
            "resourceId": "TW_01",
            "resourceType": "TOWER_WAGON",
            "availabilityProbability": 1,
            "department": None,
            "capacity": 1,
            "eligibleTaskIds": ["A", "B"],
        },
        {
            "resourceId": "TW_02",
            "resourceType": "TOWER_WAGON",
            "availabilityProbability": 1,
            "department": "ENGINEERING",
            "capacity": 1,
            "eligibleTaskIds": ["A"],
        },
    ]
    result = run_planning_request(request(tasks, availableResources=resources))
    assignments = {block.task_ids[0]: block.resource_ids[0] for block in result.blocks}
    assert assignments == {"A": "TW_02", "B": "TW_01"}


def test_max_train_availability_prefers_lower_impact_corridor_window():
    windows = [
        {
            "sectionId": "SEC_A",
            "startTime": START.isoformat(),
            "endTime": (START + timedelta(hours=1)).isoformat(),
            "estimatedTrainsAffected": 8,
            "trafficLoadScore": 100,
        },
        {
            "sectionId": "SEC_A",
            "startTime": (START + timedelta(hours=1)).isoformat(),
            "endTime": (START + timedelta(hours=2)).isoformat(),
            "estimatedTrainsAffected": 1,
            "trafficLoadScore": 15,
        },
    ]
    result = run_planning_request(
        request(
            [task("A", duration=30)],
            strategy="MAX_TRAIN_AVAILABILITY",
            candidateWindows=windows,
            useCandidateWindows=True,
        )
    )
    assert result.blocks[0].start_time >= START + timedelta(hours=1)


def test_critical_first_prefers_high_priority_high_risk_task():
    tasks = [
        task("LOW", priority=10, risk=0.01),
        task("CRITICAL", priority=99, risk=0.95),
    ]
    result = run_planning_request(
        request(
            tasks,
            strategy="CRITICAL_FIRST",
            planningHorizon={
                "start": START.isoformat(),
                "end": (START + timedelta(hours=1)).isoformat(),
            },
        )
    )
    assert len(result.blocks) == 1
    assert result.blocks[0].task_ids == ["CRITICAL"]
    assert [item.task_id for item in result.unscheduled_tasks] == ["LOW"]


def test_resource_availability_is_a_hard_constraint():
    requiring = {**task("A"), "towerWagonRequired": True}
    resources = [{
        "resourceId": "TW_SHORT",
        "resourceType": "TOWER_WAGON",
        "availabilityProbability": 1,
        "eligibleTaskIds": ["A"],
        "availabilityWindows": [{
            "start": START.isoformat(),
            "end": (START + timedelta(minutes=30)).isoformat(),
        }],
    }]
    result = run_planning_request(request([requiring], availableResources=resources))
    assert result.blocks == []
    assert [item.task_id for item in result.unscheduled_tasks] == ["A"]


def test_inconsistent_fixed_blocks_return_infeasible_without_fake_plan():
    fixed = [
        {
            "blockId": "FIXED_1",
            "sectionId": "SEC_A",
            "startTime": START.isoformat(),
            "endTime": (START + timedelta(hours=1)).isoformat(),
        },
        {
            "blockId": "FIXED_2",
            "sectionId": "SEC_A",
            "startTime": (START + timedelta(minutes=30)).isoformat(),
            "endTime": (START + timedelta(hours=1, minutes=30)).isoformat(),
        },
    ]
    result = run_planning_request(request([], fixedBlocks=fixed))
    assert result.solver_status is SolverStatus.INFEASIBLE
    assert result.blocks == []


def test_fastapi_optimizer_adapter_returns_canonical_response():
    result = asyncio.run(optimize_plan(request([task("HTTP_A", duration=30)])))
    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.solver_version == "cp-sat-v1"
    assert result.blocks[0].task_ids == ["HTTP_A"]


def test_replan_mode_requires_effective_at():
    payload = request([]).model_dump(by_alias=True, mode="json")
    payload["mode"] = "REPLAN"
    with pytest.raises(ValueError, match="effectiveAt is required"):
        PlanningRequest.model_validate(payload)


def test_replan_fixed_block_is_preserved_as_a_hard_constraint():
    fixed = [{
        "blockId": "LOCKED_A",
        "sectionId": "SEC_A",
        "startTime": START.isoformat(),
        "endTime": (START + timedelta(hours=1)).isoformat(),
        "taskIds": ["FIXED_TASK"],
        "resourceIds": [],
        "blockTypes": ["TRAFFIC"],
    }]
    result = run_planning_request(request(
        [task("MOVABLE", duration=30)],
        mode="REPLAN",
        effectiveAt=START.isoformat(),
        fixedBlocks=fixed,
    ))
    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.blocks[0].start_time >= START + timedelta(hours=1)


def test_replan_resource_outage_is_enforced_inside_optimizer():
    requiring = {**task("OUTAGE_TASK", duration=30), "towerWagonRequired": True}
    resources = [{
        "resourceId": "TW_OUT",
        "resourceType": "TOWER_WAGON",
        "availabilityProbability": 1,
        "eligibleTaskIds": ["OUTAGE_TASK"],
        "availabilityWindows": [{
            "start": START.isoformat(),
            "end": (START + timedelta(hours=2)).isoformat(),
        }],
    }]
    result = run_planning_request(request(
        [requiring],
        mode="REPLAN",
        effectiveAt=START.isoformat(),
        availableResources=resources,
        disruptions={"unavailableResources": [{
            "resourceId": "TW_OUT",
            "unavailableFrom": START.isoformat(),
            "unavailableTo": (START + timedelta(hours=2)).isoformat(),
        }]},
    ))
    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.blocks == []
    assert [item.task_id for item in result.unscheduled_tasks] == ["OUTAGE_TASK"]


def test_replan_section_disruption_is_a_hard_constraint_for_all_block_types():
    result = run_planning_request(request(
        [task("DELAYED_SECTION_TASK", duration=30)],
        mode="REPLAN",
        effectiveAt=START.isoformat(),
        disruptions={"unavailableSectionIntervals": [{
            "sectionId": "SEC_A",
            "unavailableFrom": START.isoformat(),
            "unavailableTo": (START + timedelta(hours=1)).isoformat(),
        }]},
    ))
    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.blocks[0].start_time >= START + timedelta(hours=1)


def test_normal_mode_output_remains_deterministic():
    normal = request([task("NORMAL", duration=30)])
    explicit = request([task("NORMAL", duration=30)], mode="NORMAL")
    assert run_planning_request(normal).model_dump() == run_planning_request(explicit).model_dump()
