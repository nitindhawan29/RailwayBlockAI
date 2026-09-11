# RailwayBlockAI
AI-powered railway maintenance block planning system to maximize asset availability and optimize maintenance scheduling.

## CP-SAT development setup

The `optimizer` package is reserved for the backend-independent optimization core. CP-0 only establishes the package and verifies OR-Tools; it does not contain railway scheduling logic.

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m pytest
```

## CP-1 schema boundary

`optimizer/schemas.py` validates the enriched planner input and solver-result JSON boundary. It does not implement railway scheduling logic. All timestamps must include timezone information. Department remains a validated string because canonical labels are not yet frozen, and resource location/time semantics are intentionally deferred.

## CP-2 deterministic time grid

`SolverTimeGrid` converts aware datetimes relative to the planning-horizon start into integer solver slots using a configurable grid with a five-minute weekly default. Feasible windows round inward, occupancy intervals round outward, and durations round upward. Negative raw offsets are preserved; horizon clipping and scheduling logic are not implemented yet.

## CP-3 duration reservation

Duration reservation uses the predicted duration and computes `ceil(predicted * overrunProbability * 0.5)`, adds that buffer to obtain the effective duration, then rounds upward through `SolverTimeGrid`. Requested duration is not currently part of the formula, and no scheduling logic exists yet. The explicit formula gives 145 reserved minutes for a 132-minute prediction, 0.18 overrun probability, and five-minute grid; an older 140-minute integration example is inconsistent with that formula.

## CP-4 Shadow Block candidates

Every task produces one singleton candidate, with additional valid two- and three-task cross-department candidates. Same section alone is not sufficient: grouped tasks need a common grid-feasible window, use the maximum CP-3 reservation rather than a sum, and include at most one task per exact department string under the conservative V1 assumption. Same-department parallelism is not assumed. Resource feasibility is deferred to CP-7, corridor-window mapping is not yet applied, and no CP-SAT scheduling exists yet.

## CP-5 basic CP-SAT scheduling

CP-5 is the first real OR-Tools CP-SAT model. Only candidates that remain feasible after clipping their windows to the exact planning horizon receive optional intervals. Each task can appear at most once, same-section maintenance intervals cannot overlap, and different sections may schedule simultaneously. The internal `BASIC_COVERAGE` objective maximizes scheduled tasks first and minimizes selected block count second; it is not a product strategy such as `BALANCED` or `CRITICAL_FIRST`. Train traffic, resources, fixed blocks, and replanning are not included yet.

## CP-6 passenger and freight protection

Passenger movements and freight forecasts are hard section occupancy in V1. Traffic intervals round outward, are clipped to the exact solver horizon, and must not overlap inward-rounded maintenance on the same section; traffic on different sections remains independent. Overlapping traffic records do not invalidate the optimizer because maintenance is checked against each record without requiring traffic records to avoid one another. `BASIC_COVERAGE` is unchanged. Resource constraints and affected-train KPIs are not included yet.

## CP-7 tower-wagon assignment

Tower-wagon demand comes only from each task's `towerWagonRequired` flag, and every parallel requiring task contributes one physical wagon. Only the exact resource type `TOWER_WAGON` is assigned. Presence in `availableResources` means horizon-level availability in V1; `availabilityProbability` remains metadata and has no threshold. A physical resource ID cannot overlap itself across selected blocks, while location, travel time, availability intervals, crews, and `requestedCrewSize` allocation remain deferred. CP-6 traffic protection and `BASIC_COVERAGE` remain unchanged, and no final product strategy is implemented yet.

## CP-8 fixed-block replanning

`FixedBlock` represents authoritative locked or executed occupancy selected by the backend. Replanning never moves or edits a fixed block: its time rounds outward only for conservative solver protection, while the original timestamps are preserved in the result. Fixed section occupancy blocks movable maintenance, fixed task IDs cannot be scheduled again, and fixed resource IDs reserve those physical resources even when an ID is absent from `availableResources`. Overlapping mandatory fixed blocks on one section, fixed blocks sharing a resource, or fixed maintenance conflicting with same-section passenger/freight traffic make the replan `INFEASIBLE`; touching intervals remain valid. Updated traffic, available resources, tasks, and candidates represent disruptions without event schemas. The backend remains responsible for disruption history and plan versioning, `BASIC_COVERAGE` applies only to movable work, and final strategies remain deferred to CP-9.

## CP-9 optimization strategies

Strategy objectives apply only to movable candidates and never weaken the CP-5 through CP-8 hard constraints. `BALANCED` maximizes `10 * priorityScore`, then task coverage, then fewer blocks. `CRITICAL_FIRST` maximizes `priorityScore + 100 * failureRisk`, then task coverage, then fewer blocks. `MAX_MAINTENANCE_CLEARANCE` maximizes task coverage and then fewer blocks. `MAX_TRAIN_AVAILABILITY` V1 maximizes task coverage, minimizes total movable maintenance closure slots, and then minimizes blocks. Closure slots are a maintenance-closure proxy because `DisruptionPenalty` and `affectedTrainMinutes` are not frozen; known train overlap remains forbidden, fixed blocks do not score, and CP-9 produces no KPI claim.

## CP-10 deterministic output mapping

CP-10 is a pure output and conservative-diagnostics layer over an already-solved CP-9 result; optimization constraints and objectives are unchanged. Movable block IDs are deterministically derived from candidate IDs, while fixed block IDs and exact authoritative timestamps are preserved. Selected and fixed task IDs are excluded from the deterministic unscheduled set, whose small reason taxonomy makes no unsat-core or priority-only causal claims. `MAX_TRAIN_AVAILABILITY` remains a maintenance-closure proxy, not `affectedTrainMinutes`.

## CP-10B optimizer response contract

Optimizer V1 resolves the public response contract by making `utilizationPct` and `affectedTrainMinutes` nullable; both are emitted as `null` until authoritative KPI formulas exist, never as fabricated zeroes or percentages. The `MAX_TRAIN_AVAILABILITY` closure-slot metric remains only an optimization proxy and is not mapped to `affectedTrainMinutes`. `reservedDurationMin` remains required and positive, `taskIds` remains non-empty, and the frozen solver version is `cp-sat-v1`.

`PlanningOutput` remains the richer internal view containing preserved fixed blocks for diagnostics. Public `PlanningResponse.blocks` contains only newly optimized movable blocks. During replanning, fixed blocks remain authoritative inputs and hard constraints; the backend combines those existing commitments with the newly returned movable blocks when creating a persisted plan version. That combination is an architectural boundary, not CP-SAT persistence logic.

## CP-11 optimizer orchestration

`run_planning_request` is the final backend-independent optimizer entry point: `PlanningRequest` → caller-selected `SolverTimeGrid` → CP-4 Shadow Block generation → timed CP-9 strategy solve → CP-10 `PlanningResponse`. The default grid is five minutes, and callers may explicitly supply another positive whole-minute step. Only the solver call contributes to `solverTimeMs`.

Optimizer V1 supports deterministic grids and block IDs, risk-buffer reservations, singleton and grouped Shadow Blocks, all four strategies, passenger/freight hard protection, physical tower-wagon assignment, fixed-block replanning, conservative unscheduled reasons, and nullable unsupported KPIs. Non-empty `candidateWindows` are explicitly rejected because their task mapping is not frozen. Crew scheduling, resource location/travel, utilization and affected-train-minute formulas, backend persistence/versioning, and AI HTTP integration remain outside the optimizer core; `availabilityProbability` remains metadata only.
