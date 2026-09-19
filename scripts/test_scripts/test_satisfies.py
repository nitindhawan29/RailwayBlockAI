
import sys
sys.path.append('AI/ml_orchestrator')
from app.optimizer.cp_sat.wrapper import _resource_satisfies_role, ResourceSpec, TaskSpec, ResourceRole

res = ResourceSpec(
    resource_id='TM_01', resource_type='TAMPING_MACHINE', department='ENGINEERING',
    skills=['TRACK_TAMPING'], capacity=1, status='AVAILABLE',
    available_from_min=0, available_to_min=10000, availability_probability=0.9
)
task = TaskSpec(
    task_id='t1', section_id=1, department='ENGINEERING',
    earliest_start_min=0, latest_finish_min=1000, adjusted_duration_min=120,
    traffic_block_required=False, disconnection_required=False, power_block_required=False,
    tower_wagon_required=False, machine_required='Tamping Machine', requested_crew_size=0,
    priority_weight=5.0, failure_risk=0.5, corridor_penalty=0.5, overrun_probability=0.2
)

print(_resource_satisfies_role(res, task, ResourceRole.MACHINE.value))

