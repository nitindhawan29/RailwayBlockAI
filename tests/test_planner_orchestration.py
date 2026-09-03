from datetime import datetime, timedelta, timezone

import pytest

import optimizer.planner as planner_module
from optimizer.cp_sat_solver import ReplanScheduleResult
from optimizer.grouping import generate_shadow_block_candidates
from optimizer.output import CP_SAT_SOLVER_VERSION
from optimizer.planner import (
    CANDIDATE_WINDOWS_UNSUPPORTED_MESSAGE,
    PlanningOrchestrationError,
    UnsupportedPlanningInputError,
    run_planning_request,
)
from optimizer.schemas import (
    CandidateWindow,
    FixedBlock,
    PlanningHorizon,
    PlanningRequest,
    PlanningResponse,
    PlanningStrategy,
    PlanningTask,
    SolverStatus,
)


ORIGIN = datetime(2026, 9, 1, tzinfo=timezone.utc)


def make_task(
    task_id: str,
    *,
    section_id: str = "SEC_X",
    start: datetime | None = None,
    end: datetime | None = None,
    predicted_duration_min: int = 30,
) -> PlanningTask:
    return PlanningTask(
        task_id=task_id,
        section_id=section_id,
        department="ENGG",
        work_type="maintenance",
        priority_score=50,
        failure_risk=0.2,
        requested_duration_min=predicted_duration_min,
        predicted_duration_min=predicted_duration_min,
        overrun_probability=0,
        earliest_start=start if start is not None else ORIGIN,
        latest_finish=end if end is not None else ORIGIN + timedelta(hours=2),
    )


def make_request(
    *,
    tasks: list[PlanningTask] | None = None,
    candidate_windows: list[CandidateWindow] | None = None,
    fixed_blocks: list[FixedBlock] | None = None,
    strategy: PlanningStrategy = PlanningStrategy.BALANCED,
    horizon_start: datetime = ORIGIN,
    horizon_end: datetime | None = None,
) -> PlanningRequest:
    return PlanningRequest(
        run_id="RUN_1",
        planning_horizon=PlanningHorizon(
            start=horizon_start,
            end=horizon_end if horizon_end is not None else horizon_start + timedelta(hours=2),
        ),
        strategy=strategy,
        tasks=[] if tasks is None else tasks,
        candidate_windows=[] if candidate_windows is None else candidate_windows,
        fixed_blocks=[] if fixed_blocks is None else fixed_blocks,
    )


def candidate_window() -> CandidateWindow:
    return CandidateWindow(
        section_id="SEC_X",
        start_time=ORIGIN,
        end_time=ORIGIN + timedelta(hours=1),
        estimated_trains_affected=0,
        traffic_load_score=0,
    )


def test_valid_request_returns_planning_response() -> None:
    result = run_planning_request(make_request(tasks=[make_task("A")]))

    assert isinstance(result, PlanningResponse)


def test_non_request_input_is_rejected() -> None:
    with pytest.raises(TypeError, match="request must be a PlanningRequest"):
        run_planning_request({})  # type: ignore[arg-type]


def test_grid_origin_is_planning_horizon_start() -> None:
    horizon_start = ORIGIN + timedelta(minutes=2)
    task = make_task(
        "A",
        start=horizon_start + timedelta(minutes=1),
        end=horizon_start + timedelta(hours=1),
        predicted_duration_min=5,
    )
    result = run_planning_request(
        make_request(tasks=[task], horizon_start=horizon_start)
    )

    assert result.blocks[0].start_time == horizon_start + timedelta(minutes=5)


def test_explicit_step_minutes_controls_reserved_duration() -> None:
    task = make_task("A", predicted_duration_min=6)
    result = run_planning_request(make_request(tasks=[task]), step_minutes=7)

    assert result.blocks[0].reserved_duration_min == 7


def test_default_step_minutes_is_five() -> None:
    task = make_task("A", predicted_duration_min=6)
    result = run_planning_request(make_request(tasks=[task]))

    assert result.blocks[0].reserved_duration_min == 10


@pytest.mark.parametrize("value", (0, -1))
def test_nonpositive_step_is_rejected(value: int) -> None:
    with pytest.raises(ValueError, match="step_minutes must be positive"):
        run_planning_request(make_request(), step_minutes=value)


@pytest.mark.parametrize("value", (True, 2.5, "5"))
def test_noninteger_step_is_rejected(value: object) -> None:
    with pytest.raises(TypeError, match="step_minutes must be an integer"):
        run_planning_request(make_request(), step_minutes=value)  # type: ignore[arg-type]


def test_solver_time_is_nonnegative_integer() -> None:
    result = run_planning_request(make_request(tasks=[make_task("A")]))

    assert isinstance(result.solver_time_ms, int)
    assert not isinstance(result.solver_time_ms, bool)
    assert result.solver_time_ms >= 0


def test_solver_time_uses_high_resolution_timer(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    readings = iter((1_000_000_000, 1_002_500_000))
    monkeypatch.setattr(planner_module, "perf_counter_ns", lambda: next(readings))

    result = run_planning_request(make_request())

    assert result.solver_time_ms == 2


def test_solver_version_reuses_frozen_constant() -> None:
    result = run_planning_request(make_request())

    assert result.solver_version == CP_SAT_SOLVER_VERSION == "cp-sat-v1"


def test_orchestration_does_not_mutate_request() -> None:
    request = make_request(tasks=[make_task("A")])
    before = request.model_dump(by_alias=True)

    run_planning_request(request)

    assert request.model_dump(by_alias=True) == before


def test_empty_candidate_windows_are_supported() -> None:
    result = run_planning_request(make_request(candidate_windows=[]))

    assert result.solver_status is SolverStatus.OPTIMAL


def test_nonempty_candidate_windows_are_rejected() -> None:
    with pytest.raises(UnsupportedPlanningInputError):
        run_planning_request(make_request(candidate_windows=[candidate_window()]))


def test_candidate_window_error_message_is_exact() -> None:
    with pytest.raises(
        UnsupportedPlanningInputError,
        match="candidateWindows-to-task mapping is not frozen for optimizer V1",
    ) as error:
        run_planning_request(make_request(candidate_windows=[candidate_window()]))

    assert str(error.value) == CANDIDATE_WINDOWS_UNSUPPORTED_MESSAGE


def test_unsupported_input_error_is_an_orchestration_error() -> None:
    assert issubclass(UnsupportedPlanningInputError, PlanningOrchestrationError)


def test_nonempty_candidate_windows_are_not_silently_generated(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    called = False

    def forbidden_generation(*args: object, **kwargs: object) -> tuple[object, ...]:
        nonlocal called
        called = True
        return ()

    monkeypatch.setattr(
        planner_module,
        "generate_shadow_block_candidates",
        forbidden_generation,
    )

    with pytest.raises(UnsupportedPlanningInputError):
        run_planning_request(make_request(candidate_windows=[candidate_window()]))

    assert not called


def test_empty_tasks_return_valid_empty_response() -> None:
    result = run_planning_request(make_request())

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.blocks == []
    assert result.unscheduled_tasks == []


def test_fixed_only_request_returns_no_new_public_blocks() -> None:
    fixed = FixedBlock(
        block_id="BLOCK_LOCKED",
        section_id="SEC_X",
        start_time=ORIGIN + timedelta(minutes=30),
        end_time=ORIGIN + timedelta(minutes=60),
        task_ids=[],
        resource_ids=[],
        block_types=["TRAFFIC"],
    )
    result = run_planning_request(make_request(fixed_blocks=[fixed]))

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.blocks == []


def test_public_response_serializes_with_camel_case() -> None:
    result = run_planning_request(make_request(tasks=[make_task("A")]))
    dumped = result.model_dump(by_alias=True)

    assert dumped["solverVersion"] == "cp-sat-v1"
    assert dumped["blocks"][0]["blockId"].startswith("BLOCK__")
    assert dumped["blocks"][0]["utilizationPct"] is None


def test_candidate_generation_is_connected_directly(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    original = generate_shadow_block_candidates
    observed: dict[str, object] = {}

    def recording_generation(
        tasks: list[PlanningTask],
        time_grid: object,
    ) -> tuple[object, ...]:
        observed["tasks"] = tasks
        observed["origin"] = time_grid.origin  # type: ignore[attr-defined]
        return original(tasks, time_grid)  # type: ignore[arg-type]

    monkeypatch.setattr(
        planner_module,
        "generate_shadow_block_candidates",
        recording_generation,
    )
    request = make_request(tasks=[make_task("A")])

    run_planning_request(request)

    assert observed["tasks"] is request.tasks
    assert observed["origin"] == request.planning_horizon.start


def test_strategy_solver_result_flows_to_output_builder(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    observed: dict[str, object] = {}
    original_builder = planner_module.build_planning_response

    def recording_builder(**kwargs: object) -> PlanningResponse:
        observed.update(kwargs)
        return original_builder(**kwargs)  # type: ignore[arg-type]

    monkeypatch.setattr(planner_module, "build_planning_response", recording_builder)
    request = make_request(tasks=[make_task("A")])

    run_planning_request(request)

    assert isinstance(observed["solve_result"], ReplanScheduleResult)
    assert observed["strategy"] is request.strategy
    assert observed["tasks"] is request.tasks


def test_solver_timer_excludes_candidate_generation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    events: list[str] = []
    original_generation = planner_module.generate_shadow_block_candidates
    original_solver = planner_module.solve_strategy_schedule

    def generation(*args: object, **kwargs: object) -> object:
        events.append("generate")
        return original_generation(*args, **kwargs)  # type: ignore[arg-type]

    def timer() -> int:
        events.append("timer")
        return 1_000_000

    def solver(*args: object, **kwargs: object) -> object:
        events.append("solve")
        return original_solver(*args, **kwargs)  # type: ignore[arg-type]

    monkeypatch.setattr(planner_module, "generate_shadow_block_candidates", generation)
    monkeypatch.setattr(planner_module, "perf_counter_ns", timer)
    monkeypatch.setattr(planner_module, "solve_strategy_schedule", solver)

    run_planning_request(make_request())

    assert events == ["generate", "timer", "solve", "timer"]
