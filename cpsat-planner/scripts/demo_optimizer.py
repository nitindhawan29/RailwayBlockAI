from __future__ import annotations

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path


REPOSITORY_ROOT = Path(__file__).resolve().parents[1]
if str(REPOSITORY_ROOT) not in sys.path:
    sys.path.insert(0, str(REPOSITORY_ROOT))

from optimizer.planner import run_planning_request
from optimizer.schemas import (
    AvailableResource,
    FixedBlock,
    FreightForecast,
    PlanningHorizon,
    PlanningRequest,
    PlanningStrategy,
    PlanningTask,
    TrainMovement,
)


ORIGIN = datetime(2026, 9, 1, tzinfo=timezone.utc)


def at(minutes: int) -> datetime:
    return ORIGIN + timedelta(minutes=minutes)


def task(
    task_id: str,
    section_id: str,
    department: str,
    start_minute: int,
    end_minute: int,
    *,
    duration_minutes: int,
    priority_score: int,
    requires_tower_wagon: bool = False,
) -> PlanningTask:
    return PlanningTask(
        taskId=task_id,
        sectionId=section_id,
        department=department,
        workType="maintenance",
        requestedDurationMin=duration_minutes,
        predictedDurationMin=duration_minutes,
        overrunProbability=0,
        priorityScore=priority_score,
        failureRisk=0,
        earliestStart=at(start_minute),
        latestFinish=at(end_minute),
        towerWagonRequired=requires_tower_wagon,
    )


def print_response(title: str, strategy: PlanningStrategy, response: object) -> None:
    print(f"\n=== {title} ===")
    print(
        f"strategy={strategy.value} "
        f"status={response.solver_status.value} "
        f"solverTimeMs={response.solver_time_ms}"
    )
    for block in response.blocks:
        print(
            "block "
            f"id={block.block_id} section={block.section_id} "
            f"start={block.start_time.isoformat()} end={block.end_time.isoformat()} "
            f"tasks={list(block.task_ids)} resources={list(block.resource_ids)} "
            f"reservedDurationMin={block.reserved_duration_min}"
        )
    for unscheduled in response.unscheduled_tasks:
        print(
            "unscheduled "
            f"taskId={unscheduled.task_id} reason={unscheduled.reason}"
        )
    print("response JSON (nullable unsupported KPIs remain null):")
    print(response.model_dump_json(by_alias=True, indent=2))


def initial_plan() -> None:
    request = PlanningRequest(
        runId="DEMO_INITIAL",
        planningHorizon=PlanningHorizon(start=at(0), end=at(120)),
        strategy="BALANCED",
        tasks=[
            task("A", "SEC_X", "OHE", 0, 60, duration_minutes=30, priority_score=70),
            task(
                "B",
                "SEC_X",
                "SIGNAL",
                0,
                60,
                duration_minutes=30,
                priority_score=70,
                requires_tower_wagon=True,
            ),
            task(
                "C",
                "SEC_Y",
                "OHE",
                15,
                45,
                duration_minutes=30,
                priority_score=10,
                requires_tower_wagon=True,
            ),
        ],
        trainMovements=[
            TrainMovement(
                trainId="PAX_01",
                sectionId="SEC_X",
                entryTime=at(0),
                exitTime=at(15),
            )
        ],
        freightForecasts=[
            FreightForecast(
                trainId="FRT_01",
                sectionId="SEC_X",
                entryTime=at(45),
                exitTime=at(60),
            )
        ],
        availableResources=[
            AvailableResource(
                resourceId="TW_01",
                resourceType="TOWER_WAGON",
                availabilityProbability=1,
            )
        ],
        fixedBlocks=[],
        candidateWindows=[],
    )
    response = run_planning_request(request)
    selected_task_groups = [tuple(block.task_ids) for block in response.blocks]
    assert ("A", "B") in selected_task_groups
    assert any(item.task_id == "C" for item in response.unscheduled_tasks)
    print("traffic: passenger SEC_X 00:00-00:15; freight SEC_X 00:45-01:00")
    print("resource: TW_01 available")
    print_response("INITIAL PLAN", request.strategy, response)


def replanned_work() -> None:
    request = PlanningRequest(
        runId="DEMO_REPLAN",
        planningHorizon=PlanningHorizon(start=at(0), end=at(120)),
        strategy="BALANCED",
        tasks=[
            task("A", "SEC_X", "OHE", 0, 60, duration_minutes=30, priority_score=70),
            task(
                "D",
                "SEC_Y",
                "SIGNAL",
                0,
                60,
                duration_minutes=15,
                priority_score=50,
                requires_tower_wagon=True,
            ),
        ],
        trainMovements=[
            TrainMovement(
                trainId="PAX_UPDATED",
                sectionId="SEC_Y",
                entryTime=at(0),
                exitTime=at(15),
            )
        ],
        freightForecasts=[],
        availableResources=[
            AvailableResource(
                resourceId="TW_01",
                resourceType="TOWER_WAGON",
                availabilityProbability=1,
            )
        ],
        fixedBlocks=[
            FixedBlock(
                blockId="BLOCK_LOCKED",
                sectionId="SEC_X",
                startTime=at(15),
                endTime=at(45),
                taskIds=["A"],
                resourceIds=["TW_01"],
            )
        ],
        candidateWindows=[],
    )
    response = run_planning_request(request)
    assert all("A" not in block.task_ids for block in response.blocks)
    assert all(item.task_id != "A" for item in response.unscheduled_tasks)
    movable = next(block for block in response.blocks if block.task_ids == ["D"])
    assert movable.start_time == at(45)
    print("\nlocked block retained by the replanning input:")
    print(
        "block id=BLOCK_LOCKED section=SEC_X "
        f"start={at(15).isoformat()} end={at(45).isoformat()} "
        "tasks=['A'] resources=['TW_01']"
    )
    print("update: passenger SEC_Y 00:00-00:15; TW_01 locked 00:15-00:45")
    print("locked task A is preserved and omitted from the movable-only response")
    print_response("REPLAN", request.strategy, response)


def main() -> None:
    initial_plan()
    replanned_work()


if __name__ == "__main__":
    main()
