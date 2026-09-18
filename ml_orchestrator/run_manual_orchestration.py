"""
Manual orchestrator test script.
Sends sample input data to the Railway ML Orchestrator and prints the complete output.
"""

import json
import os
import sys
from pathlib import Path

# Ensure app is importable
sys.path.insert(0, str(Path(__file__).parent))

os.environ.setdefault("BACKEND_API_KEY", "test-secret-key")
os.environ.setdefault("APP_ENV", "development")

from fastapi.testclient import TestClient
from app.main import app
from app.config import get_settings

def run_manual_test():
    get_settings.cache_clear()
    
    # Load input payload
    fixture_path = Path(__file__).parent / "tests" / "fixtures" / "request_example.json"
    if fixture_path.exists():
        with open(fixture_path, "r", encoding="utf-8") as f:
            payload = json.load(f)
    else:
        from tests.conftest import SECTION_19_REQUEST
        payload = SECTION_19_REQUEST

    print("=" * 80)
    print(">>> 1. INPUT SUMMARY GIVEN TO ORCHESTRATOR:")
    print("=" * 80)
    print(f"Request ID       : {payload.get('requestId')}")
    print(f"Planning Window  : {payload['planningContext']['planningWindow']['start']} -> {payload['planningContext']['planningWindow']['end']}")
    print(f"Total Tasks      : {len(payload.get('maintenanceTasks', []))}")
    for t in payload.get('maintenanceTasks', []):
        print(f"  - Task {t['taskId']} ({t['department']}): {t['workType']} | Severity: {t['defectSeverity']} | Req Duration: {t['requestedDurationMin']}m")
    print(f"Total Resources  : {len(payload.get('resources', []))}")
    for r in payload.get('resources', []):
        print(f"  - Resource {r['resourceId']} ({r['resourceType']}) | Skills: {r.get('skills')} | Capacity: {r.get('capacity')}")
    print(f"Train Movements  : {len(payload.get('trainMovements', []))}")
    print(f"Freight Forecasts: {len(payload.get('freightForecasts', []))}")
    print("=" * 80)
    print("\n>>> 2. EXECUTING ORCHESTRATOR PIPELINE...\n")

    with TestClient(app, raise_server_exceptions=False) as client:
        # Check health first
        health_resp = client.get("/health")
        print(f"[*] Health Check Status: {health_resp.status_code}")
        print(f"    Health Details: {json.dumps(health_resp.json(), indent=2)}\n")

        headers = {
            "Authorization": "Bearer test-secret-key",
            "X-Contract-Version": "1.0",
            "Content-Type": "application/json",
        }

        # Run orchestration
        response = client.post("/api/v1/orchestrate", json=payload, headers=headers)
        
        print("=" * 80)
        print(f">>> 3. ORCHESTRATOR RESPONSE (HTTP {response.status_code}):")
        print("=" * 80)
        
        if response.status_code != 200:
            print("ERROR RESPONSE:")
            print(response.text)
            return

        res_data = response.json()
        print(json.dumps(res_data, indent=2))
        
        print("\n" + "=" * 80)
        print(">>> 4. KEY METRICS & RESULTS HIGHLIGHTS:")
        print("=" * 80)
        print(f"Status               : {res_data.get('status')}")
        print(f"Plan ID              : {res_data.get('planId')}")
        print(f"Scheduled Tasks      : {res_data.get('summary', {}).get('scheduledMaintenanceTasks')}/{res_data.get('summary', {}).get('totalMaintenanceTasks')}")
        print(f"Recommended Blocks   : {res_data.get('summary', {}).get('recommendedBlockCount')}")
        print(f"Total Block Minutes  : {res_data.get('summary', {}).get('totalBlockMinutes')}")
        print(f"Solver Status (CP-SAT): {res_data.get('optimizer', {}).get('status')} in {res_data.get('optimizer', {}).get('solveDurationMs')}ms")
        
        print("\n--- Pipeline Components Executed ---")
        for comp in res_data.get('components', []):
            print(f"  [{comp.get('name')}] Status: {comp.get('status')} | Version: {comp.get('version')} | Latency: {comp.get('latencyMs')}ms")

        print("\n--- Recommended Maintenance Blocks ---")
        for idx, blk in enumerate(res_data.get('recommendedBlocks', []), 1):
            print(f"  Block #{idx} (ID: {blk.get('blockId')}):")
            print(f"    Section ID   : {blk.get('sectionId')}")
            print(f"    Time Window  : {blk.get('startTime')} -> {blk.get('endTime')} ({blk.get('durationMin')} min)")
            print(f"    Tasks Covered: {blk.get('maintenanceTaskIds')}")
            print(f"    Resources    : {[ra['resourceId'] + ' (' + ra['role'] + ')' for ra in blk.get('resourceAssignments', [])]}")
            print(f"    Traffic Impact: {blk.get('affectedTraffic')}")

        if res_data.get('unscheduledTasks'):
            print("\n--- Unscheduled Tasks ---")
            for ut in res_data.get('unscheduledTasks', []):
                print(f"  Task {ut.get('maintenanceTaskId')}: Reason={ut.get('reasonCode')} - {ut.get('message')}")

        print("\n--- KPIs ---")
        for k, v in res_data.get('kpis', {}).items():
            print(f"  {k}: {v}")

        print("=" * 80)

if __name__ == "__main__":
    run_manual_test()
