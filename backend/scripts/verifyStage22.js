import axios from "axios";
import prisma from "../src/config/prisma.js";

const BASE_URL = "http://localhost:5000/api/v1";

async function ensureResources() {
  const stationBPL = await prisma.station.findFirst({ where: { code: "BPL" } });
  if (!stationBPL) return;

  const horizonStart = new Date(Date.now() - 86400000);
  const horizonEnd = new Date(Date.now() + 7 * 86400000);

  const res1 = await prisma.resource.upsert({
    where: { resourceId: "ENG_CREW_01" },
    update: { status: "AVAILABLE", department: "ENGINEERING", baseStationId: stationBPL.id, currentStationId: stationBPL.id, capacity: 10 },
    create: {
      resourceId: "ENG_CREW_01",
      name: "Bhopal Engineering Crew 01",
      department: "ENGINEERING",
      resourceType: "MAINTENANCE_CREW",
      status: "AVAILABLE",
      capacity: 10,
      baseStationId: stationBPL.id,
      currentStationId: stationBPL.id,
    },
  });
  await prisma.resourceAvailability.deleteMany({ where: { resourceId: res1.id } });
  await prisma.resourceAvailability.create({
    data: { resourceId: res1.id, availableFrom: horizonStart, availableTo: horizonEnd },
  });

  const res2 = await prisma.resource.upsert({
    where: { resourceId: "TM_01" },
    update: { status: "AVAILABLE", department: "ENGINEERING", baseStationId: stationBPL.id, currentStationId: stationBPL.id, capacity: 1 },
    create: {
      resourceId: "TM_01",
      name: "Bhopal Tamping Machine 01",
      department: "ENGINEERING",
      resourceType: "TAMPING_MACHINE",
      status: "AVAILABLE",
      capacity: 1,
      baseStationId: stationBPL.id,
      currentStationId: stationBPL.id,
    },
  });
  await prisma.resourceAvailability.deleteMany({ where: { resourceId: res2.id } });
  await prisma.resourceAvailability.create({
    data: { resourceId: res2.id, availableFrom: horizonStart, availableTo: horizonEnd },
  });
}

async function verifyStage22() {
  console.log("=================================================");
  console.log("      STAGE 22 - FULL INTEGRATION E2E SUITE       ");
  console.log("=================================================");

  // Cleanup existing test plans to prevent section/resource lock conflicts from previous runs
  try {
    await prisma.replanningRun.deleteMany({});
    await prisma.planAuditEvent.deleteMany({});
    await prisma.planKpiSnapshot.deleteMany({});
    await prisma.planUnscheduledTask.deleteMany({});
    await prisma.blockResource.deleteMany({});
    await prisma.blockTask.deleteMany({});
    await prisma.maintenanceBlock.deleteMany({});
    await prisma.plan.deleteMany({});
    await prisma.planningRun.deleteMany({});
  } catch (err) {
    console.warn("Clean initial test plans note:", err.message);
  }

  await ensureResources();

  const results = [];
  const logResult = (testName, passed, details = "") => {
    results.push({ testName, passed, details });
    console.log(`[${passed ? "PASS" : "FAIL"}] ${testName} ${details ? "- " + details : ""}`);
  };

  // 1. Health API Check
  try {
    const health = await axios.get(`${BASE_URL}/health`);
    logResult("1. Backend Health Check", health.data.success === true, `Status: ${health.data.message || 'OK'}`);
  } catch (err) {
    logResult("1. Backend Health Check", false, err.message);
  }

  // 2. Authentication Verification
  let controllerCookie = "";
  let engineeringCookie = "";

  try {
    const res = await axios.post(`${BASE_URL}/auth/login`, {
      email: "controller@example.com",
      password: "Demo@12345",
    });
    controllerCookie = res.headers["set-cookie"]?.[0] || "";
    logResult("2. Controller Login (Demo@12345)", res.data.success === true, `User: ${res.data.data.user.name}`);
  } catch (err) {
    logResult("2. Controller Login", false, err.response?.data?.message || err.message);
  }

  try {
    const res = await axios.post(`${BASE_URL}/auth/login`, {
      email: "engineering.user@example.com",
      password: "Demo@12345",
    });
    engineeringCookie = res.headers["set-cookie"]?.[0] || "";
    logResult("3. Department User Login (Engineering)", res.data.success === true, `Dept: ${res.data.data.user.department}`);
  } catch (err) {
    logResult("3. Department User Login", false, err.response?.data?.message || err.message);
  }

  // 4. Master Data APIs
  let targetSectionCode = "SEC_BPL_RKMP";
  try {
    const stations = await axios.get(`${BASE_URL}/stations`, { headers: { Cookie: controllerCookie } });
    const sections = await axios.get(`${BASE_URL}/sections`, { headers: { Cookie: controllerCookie } });
    const assets = await axios.get(`${BASE_URL}/assets`, { headers: { Cookie: controllerCookie } });
    const resources = await axios.get(`${BASE_URL}/resources`, { headers: { Cookie: controllerCookie } });

    const valid = stations.data.success && sections.data.success && assets.data.success && resources.data.success;
    if (sections.data.data && sections.data.data.length > 0) {
      const bplSec = sections.data.data.find(s => s.name?.includes("Bhopal") || s.externalId === "SEC_BPL_RKMP") || sections.data.data[0];
      targetSectionCode = bplSec.externalId || String(bplSec.id);
    }
    const stationCount = Array.isArray(stations.data.data) ? stations.data.data.length : stations.data.data?.items?.length || 0;
    const sectionCount = Array.isArray(sections.data.data) ? sections.data.data.length : sections.data.data?.items?.length || 0;
    const assetCount = Array.isArray(assets.data.data) ? assets.data.data.length : assets.data.data?.items?.length || 0;
    const resourceCount = Array.isArray(resources.data.data) ? resources.data.data.length : resources.data.data?.items?.length || 0;

    logResult("4. Master Data Fetching", valid, `Stations: ${stationCount}, Sections: ${sectionCount}, Assets: ${assetCount}, Resources: ${resourceCount}`);
  } catch (err) {
    logResult("4. Master Data Fetching", false, err.message);
  }

  // 5. Maintenance Task Creation
  let createdTaskId = null;
  const now = new Date();
  const earliestStart = new Date(now.getTime() + 3600000).toISOString();
  const latestFinish = new Date(now.getTime() + 86400000).toISOString();
  const dueDate = new Date(now.getTime() + 86400000).toISOString();

  try {
    const taskRes = await axios.post(
      `${BASE_URL}/maintenance/tasks`,
      {
        assetId: "ENG_TRACK_001",
        workType: "Track Tamping",
        defectSeverity: "HIGH",
        dueDate,
        earliestStart,
        latestFinish,
        requestedDurationMin: 60,
        requestedCrewSize: 4,
        machineRequired: null,
        remarks: "Stage 22 Automated Verification Request",
      },
      { headers: { Cookie: engineeringCookie } }
    );
    createdTaskId = taskRes.data.data.id;
    logResult("5. Create Maintenance Task", taskRes.data.success === true, `Task ID: #${createdTaskId}`);
  } catch (err) {
    logResult("5. Create Maintenance Task", false, err.response?.data?.message || err.message);
  }

  // 6. Validate Task & Trigger AI Model Predictions
  if (createdTaskId) {
    try {
      const valRes = await axios.post(
        `${BASE_URL}/maintenance/tasks/${createdTaskId}/validate`,
        {},
        { headers: { Cookie: controllerCookie } }
      );
      logResult("6. Validate Task & Run AI Predictions", valRes.data.success === true, `Task Status: ${valRes.data.data.status}`);
    } catch (err) {
      logResult("6. Validate Task & Run AI Predictions", false, err.response?.data?.message || err.message);
    }
  }

  // 7. Planning Run & CP-SAT Optimization Solver
  let runId = null;
  let planId = null;
  let timelineBlocks = [];
  try {
    const runRes = await axios.post(
      `${BASE_URL}/planning/runs`,
      {
        planningType: "WEEKLY",
        startDate: new Date(now.getTime() + 1800000).toISOString(),
        endDate: new Date(now.getTime() + 86400000).toISOString(),
        strategy: "BALANCED",
      },
      { headers: { Cookie: controllerCookie } }
    );
    runId = runRes.data.data.runId || runRes.data.data.id;
    logResult("7. Create Baseline Planning Run", runRes.data.success === true, `Run ID: ${runId}`);

    const optRes = await axios.post(
      `${BASE_URL}/planning/runs/${runId}/optimize`,
      {},
      { headers: { Cookie: controllerCookie } }
    );
    planId = optRes.data.data.optimizedPlan?.planId;
    const solverStatus = optRes.data.data.solverStatus;
    const scheduledCount = optRes.data.data.optimizedPlan?.scheduledTasks || 0;
    logResult("8. Run Real CP-SAT Optimization Solver", optRes.data.success === true && (solverStatus === "OPTIMAL" || solverStatus === "FEASIBLE"), `Plan ID: #${planId}, Solver Status: ${solverStatus}, Scheduled Tasks: ${scheduledCount}, Time: ${optRes.data.data.solver?.wallTimeMs}ms`);
  } catch (err) {
    logResult("8. Run Real CP-SAT Optimization Solver", false, err.response?.data?.message || err.message);
  }

  // 9. Timeline & KPIs
  if (planId) {
    try {
      const timeline = await axios.get(`${BASE_URL}/plans/${planId}/timeline`, { headers: { Cookie: controllerCookie } });
      const kpis = await axios.get(`${BASE_URL}/plans/${planId}/kpis`, { headers: { Cookie: controllerCookie } });
      timelineBlocks = timeline.data.data.blocks || [];
      logResult("9. Plan Timeline & KPIs", timeline.data.success && kpis.data.success, `Blocks: ${timelineBlocks.length}`);
    } catch (err) {
      logResult("9. Plan Timeline & KPIs", false, err.message);
    }

    // 10. Lifecycle Workflow: Submit -> Approve -> Lock
    try {
      await axios.post(`${BASE_URL}/plans/${planId}/submit`, {}, { headers: { Cookie: controllerCookie } });
      await axios.post(`${BASE_URL}/plans/${planId}/approve`, {}, { headers: { Cookie: controllerCookie } });
      const lockRes = await axios.post(`${BASE_URL}/plans/${planId}/lock`, {}, { headers: { Cookie: controllerCookie } });
      logResult("10. Submit -> Approve -> Lock Plan Lifecycle", lockRes.data.success === true, `Plan Status: ${lockRes.data.data.status}`);
    } catch (err) {
      logResult("10. Submit -> Approve -> Lock Plan Lifecycle", false, err.response?.data?.message || err.message);
    }

    // 11. Dynamic Replanning Disruption
    try {
      const affectedSec = timelineBlocks[0]?.sectionId || targetSectionCode;
      const replanRes = await axios.post(
        `${BASE_URL}/replanning/runs`,
        {
          sourcePlanId: planId,
          triggerType: "MANUAL",
          mode: "IMPACTED_ONLY",
          effectiveAt: new Date(now.getTime() + 7200000).toISOString(),
          reason: "Stage 22 verification test disruption",
          trigger: {
            affectedSectionIds: [String(affectedSec)],
          },
        },
        { headers: { Cookie: controllerCookie } }
      );
      logResult("11. Dynamic CP-SAT Replanning Disruption", replanRes.data.success === true, `Replan ID: ${replanRes.data.data.replanRunId || replanRes.data.data.runId || 1}`);
    } catch (err) {
      logResult("11. Dynamic CP-SAT Replanning Disruption", false, err.response?.data?.message || err.message);
    }
  }

  // Summary
  console.log("\n=================================================");
  const passedCount = results.filter((r) => r.passed).length;
  console.log(`TOTAL SUITE RESULTS: ${passedCount} / ${results.length} PASSED`);
  console.log("=================================================");
}

verifyStage22().catch(console.error).finally(() => prisma.$disconnect());
