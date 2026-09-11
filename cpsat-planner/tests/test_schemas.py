import json

import pytest
from pydantic import ValidationError

from optimizer.schemas import (
    AvailableResource,
    CandidateWindow,
    FixedBlock,
    FreightForecast,
    PlanningHorizon,
    PlanningRequest,
    PlanningResponse,
    PlanningTask,
    ScheduledBlock,
    TrainMovement,
)


HORIZON_START = "2026-09-01T00:00:00Z"
HORIZON_END = "2026-09-08T00:00:00Z"


def task_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "taskId": "TDMS_09999",
        "sectionId": "SEC_MRA_GWL",
        "department": "TRD",
        "workType": "OHE adjustment",
        "priorityScore": 96.4,
        "failureRisk": 0.84,
        "requestedDurationMin": 120,
        "predictedDurationMin": 132,
        "overrunProbability": 0.18,
        "earliestStart": "2026-09-02T01:00:00Z",
        "latestFinish": "2026-09-02T05:00:00Z",
    }
    payload.update(overrides)
    return payload


def request_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "runId": "RUN_001",
        "planningHorizon": {"start": HORIZON_START, "end": HORIZON_END},
        "strategy": "BALANCED",
        "tasks": [task_payload()],
    }
    payload.update(overrides)
    return payload


def scheduled_block_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "blockId": "BLOCK_001",
        "sectionId": "SEC_MRA_GWL",
        "startTime": "2026-09-02T01:00:00Z",
        "endTime": "2026-09-02T03:20:00Z",
        "taskIds": ["TDMS_09999"],
        "blockTypes": ["TRAFFIC", "POWER"],
        "resourceIds": ["RES_00048"],
        "reservedDurationMin": 140,
        "utilizationPct": 88,
        "affectedTrainMinutes": 11,
    }
    payload.update(overrides)
    return payload


def fixed_block_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "blockId": "FIXED_001",
        "sectionId": "SEC_MRA_GWL",
        "startTime": "2026-09-03T01:00:00Z",
        "endTime": "2026-09-03T02:00:00Z",
    }
    payload.update(overrides)
    return payload


def test_minimal_valid_planning_request() -> None:
    request = PlanningRequest.model_validate(
        request_payload(tasks=[]),
    )

    assert request.run_id == "RUN_001"
    assert request.tasks == []
    assert request.candidate_windows == []
    assert request.available_resources == []
    assert request.train_movements == []
    assert request.freight_forecasts == []
    assert request.fixed_blocks == []


def test_fully_populated_planning_request() -> None:
    request = PlanningRequest.model_validate(
        request_payload(
            candidateWindows=[
                {
                    "sectionId": "SEC_MRA_GWL",
                    "startTime": "2026-09-02T00:30:00Z",
                    "endTime": "2026-09-02T05:30:00Z",
                    "estimatedTrainsAffected": 2,
                    "trafficLoadScore": 0.35,
                }
            ],
            availableResources=[
                {
                    "resourceId": "RES_00048",
                    "resourceType": "TOWER_WAGON",
                    "availabilityProbability": 0.92,
                }
            ],
            trainMovements=[
                {
                    "trainId": "TRAIN_001",
                    "sectionId": "SEC_MRA_GWL",
                    "entryTime": "2026-09-02T00:00:00Z",
                    "exitTime": "2026-09-02T00:20:00Z",
                }
            ],
            freightForecasts=[
                {
                    "trainId": "FREIGHT_001",
                    "sectionId": "SEC_MRA_GWL",
                    "entryTime": "2026-09-02T06:00:00Z",
                    "exitTime": "2026-09-02T06:30:00Z",
                }
            ],
            fixedBlocks=[
                fixed_block_payload(
                    taskIds=["TDMS_FIXED"],
                    resourceIds=["RES_FIXED"],
                    blockTypes=["TRAFFIC"],
                )
            ],
        )
    )

    assert len(request.tasks) == 1
    assert len(request.candidate_windows) == 1
    assert len(request.available_resources) == 1
    assert len(request.train_movements) == 1
    assert len(request.freight_forecasts) == 1
    assert len(request.fixed_blocks) == 1
    assert request.tasks[0].power_block_required is False


def test_valid_planning_response() -> None:
    response = PlanningResponse.model_validate(
        {
            "solverStatus": "FEASIBLE",
            "solverTimeMs": 4100,
            "blocks": [scheduled_block_payload()],
            "unscheduledTasks": [
                {"taskId": "TMS_00982", "reason": "NO_FEASIBLE_WINDOW"}
            ],
            "warnings": [],
            "solverVersion": "cp-sat-v1",
        }
    )

    assert response.solver_status.value == "FEASIBLE"
    assert response.blocks[0].reserved_duration_min == 140


def test_valid_utc_timestamps() -> None:
    horizon = PlanningHorizon.model_validate(
        {"start": HORIZON_START, "end": HORIZON_END}
    )

    assert horizon.start.utcoffset().total_seconds() == 0


def test_valid_explicit_timezone_offset_timestamps() -> None:
    horizon = PlanningHorizon.model_validate(
        {
            "start": "2026-09-01T05:30:00+05:30",
            "end": "2026-09-01T06:30:00+05:30",
        }
    )

    assert horizon.start.utcoffset().total_seconds() == 19_800


@pytest.mark.parametrize(
    "task_window",
    [
        {
            "earliestStart": "2026-08-31T22:00:00Z",
            "latestFinish": "2026-09-01T01:00:00Z",
        },
        {
            "earliestStart": "2026-09-07T23:00:00Z",
            "latestFinish": "2026-09-08T02:00:00Z",
        },
    ],
)
def test_task_window_partially_overlapping_horizon_is_accepted(
    task_window: dict[str, str],
) -> None:
    request = PlanningRequest.model_validate(
        request_payload(tasks=[task_payload(**task_window)])
    )

    assert len(request.tasks) == 1


@pytest.mark.parametrize("run_id", ["", "   "])
def test_empty_run_id_is_rejected(run_id: str) -> None:
    with pytest.raises(ValidationError):
        PlanningRequest.model_validate(request_payload(runId=run_id))


def test_unknown_strategy_is_rejected() -> None:
    with pytest.raises(ValidationError):
        PlanningRequest.model_validate(request_payload(strategy="FASTEST"))


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("priorityScore", -0.1),
        ("priorityScore", 100.1),
        ("failureRisk", -0.01),
        ("failureRisk", 1.01),
        ("overrunProbability", -0.01),
        ("overrunProbability", 1.01),
        ("requestedDurationMin", 0),
        ("requestedDurationMin", -1),
        ("predictedDurationMin", 0),
        ("predictedDurationMin", -1),
    ],
)
def test_invalid_task_numeric_bounds_are_rejected(field: str, value: float) -> None:
    with pytest.raises(ValidationError):
        PlanningTask.model_validate(task_payload(**{field: value}))


@pytest.mark.parametrize(
    ("earliest_start", "latest_finish"),
    [
        ("2026-09-02T01:00:00Z", "2026-09-02T01:00:00Z"),
        ("2026-09-02T02:00:00Z", "2026-09-02T01:00:00Z"),
    ],
)
def test_invalid_task_interval_is_rejected(
    earliest_start: str,
    latest_finish: str,
) -> None:
    with pytest.raises(ValidationError):
        PlanningTask.model_validate(
            task_payload(
                earliestStart=earliest_start,
                latestFinish=latest_finish,
            )
        )


@pytest.mark.parametrize(
    ("start", "end"),
    [
        (HORIZON_START, HORIZON_START),
        (HORIZON_END, HORIZON_START),
    ],
)
def test_invalid_planning_horizon_is_rejected(start: str, end: str) -> None:
    with pytest.raises(ValidationError):
        PlanningHorizon.model_validate({"start": start, "end": end})


@pytest.mark.parametrize("movement_model", [TrainMovement, FreightForecast])
def test_invalid_movement_interval_is_rejected(
    movement_model: type[TrainMovement] | type[FreightForecast],
) -> None:
    with pytest.raises(ValidationError):
        movement_model.model_validate(
            {
                "trainId": "TRAIN_001",
                "sectionId": "SEC_001",
                "entryTime": "2026-09-02T01:00:00Z",
                "exitTime": "2026-09-02T01:00:00Z",
            }
        )


def test_invalid_candidate_window_interval_is_rejected() -> None:
    with pytest.raises(ValidationError):
        CandidateWindow.model_validate(
            {
                "sectionId": "SEC_001",
                "startTime": "2026-09-02T02:00:00Z",
                "endTime": "2026-09-02T01:00:00Z",
                "estimatedTrainsAffected": 0,
                "trafficLoadScore": 0.4,
            }
        )


def test_invalid_fixed_block_interval_is_rejected() -> None:
    with pytest.raises(ValidationError):
        FixedBlock.model_validate(
            fixed_block_payload(endTime="2026-09-03T01:00:00Z")
        )


@pytest.mark.parametrize(
    ("model", "payload", "field"),
    [
        (
            PlanningHorizon,
            {"start": "2026-09-01T00:00:00", "end": HORIZON_END},
            "start",
        ),
        (PlanningTask, task_payload(), "earliestStart"),
        (
            ScheduledBlock,
            scheduled_block_payload(),
            "startTime",
        ),
    ],
)
def test_naive_timestamp_is_rejected(
    model: type[PlanningHorizon] | type[PlanningTask] | type[ScheduledBlock],
    payload: dict[str, object],
    field: str,
) -> None:
    payload[field] = "2026-09-02T01:00:00"

    with pytest.raises(ValidationError):
        model.model_validate(payload)


def test_duplicate_task_ids_are_rejected() -> None:
    with pytest.raises(ValidationError):
        PlanningRequest.model_validate(
            request_payload(tasks=[task_payload(), task_payload()])
        )


def test_duplicate_fixed_block_ids_are_rejected() -> None:
    with pytest.raises(ValidationError):
        PlanningRequest.model_validate(
            request_payload(
                fixedBlocks=[fixed_block_payload(), fixed_block_payload()]
            )
        )


@pytest.mark.parametrize(
    "task_window",
    [
        {
            "earliestStart": "2026-08-31T20:00:00Z",
            "latestFinish": HORIZON_START,
        },
        {
            "earliestStart": HORIZON_END,
            "latestFinish": "2026-09-08T02:00:00Z",
        },
    ],
)
def test_completely_out_of_horizon_task_is_rejected(
    task_window: dict[str, str],
) -> None:
    with pytest.raises(ValidationError):
        PlanningRequest.model_validate(
            request_payload(tasks=[task_payload(**task_window)])
        )


@pytest.mark.parametrize(
    "payload",
    [
        request_payload(unexpected=True),
        request_payload(tasks=[task_payload(unexpected=True)]),
    ],
)
def test_unknown_fields_are_rejected(payload: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        PlanningRequest.model_validate(payload)


@pytest.mark.parametrize("utilization", [-0.1, 100.1])
def test_invalid_scheduled_block_utilization_is_rejected(
    utilization: float,
) -> None:
    with pytest.raises(ValidationError):
        ScheduledBlock.model_validate(
            scheduled_block_payload(utilizationPct=utilization)
        )


def test_empty_scheduled_block_task_ids_are_rejected() -> None:
    with pytest.raises(ValidationError):
        ScheduledBlock.model_validate(scheduled_block_payload(taskIds=[]))


@pytest.mark.parametrize(
    "overrides",
    [
        {"taskIds": ["TASK_001", "TASK_001"]},
        {"resourceIds": ["RES_001", "RES_001"]},
    ],
)
def test_duplicate_scheduled_block_ids_are_rejected(
    overrides: dict[str, list[str]],
) -> None:
    with pytest.raises(ValidationError):
        ScheduledBlock.model_validate(scheduled_block_payload(**overrides))


@pytest.mark.parametrize(
    "overrides",
    [
        {"taskIds": ["TASK_001", "TASK_001"]},
        {"resourceIds": ["RES_001", "RES_001"]},
    ],
)
def test_duplicate_fixed_block_ids_in_collections_are_rejected(
    overrides: dict[str, list[str]],
) -> None:
    with pytest.raises(ValidationError):
        FixedBlock.model_validate(fixed_block_payload(**overrides))


@pytest.mark.parametrize("probability", [-0.01, 1.01])
def test_invalid_resource_availability_probability_is_rejected(
    probability: float,
) -> None:
    with pytest.raises(ValidationError):
        AvailableResource.model_validate(
            {
                "resourceId": "RES_001",
                "resourceType": "CREW",
                "availabilityProbability": probability,
            }
        )


def test_negative_estimated_trains_affected_is_rejected() -> None:
    with pytest.raises(ValidationError):
        CandidateWindow.model_validate(
            {
                "sectionId": "SEC_001",
                "startTime": "2026-09-02T01:00:00Z",
                "endTime": "2026-09-02T02:00:00Z",
                "estimatedTrainsAffected": -1,
                "trafficLoadScore": 0.4,
            }
        )


def test_model_dump_is_json_compatible_and_uses_iso_timestamps() -> None:
    request = PlanningRequest.model_validate(request_payload())

    dumped = request.model_dump(mode="json")
    encoded = json.dumps(dumped)

    assert dumped["planningHorizon"]["start"] == HORIZON_START
    assert dumped["tasks"][0]["earliestStart"].endswith("Z")
    assert '"strategy": "BALANCED"' in encoded
