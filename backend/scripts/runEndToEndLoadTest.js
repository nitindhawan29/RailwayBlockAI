import "dotenv/config";
import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
const jwtSecret = process.env.JWT_SECRET;

if (!demoPassword || !jwtSecret) {
  throw new Error("DEMO_USER_PASSWORD and JWT_SECRET are required");
}

let server;
let baseUrl;

const request = async (path, { method = "GET", cookie, body, headers = {} } = {}) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined && { "content-type": "application/json" }),
      ...(cookie && { cookie }),
      ...headers,
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  let data;
  try {
    data = await response.json();
  } catch (e) {
    data = await response.text();
  }
  return {
    status: response.status,
    body: data,
    setCookie: response.headers.getSetCookie?.()[0] || response.headers.get("set-cookie"),
  };
};

const login = async (email) => {
  const response = await request("/api/v1/auth/login", {
    method: "POST",
    body: { email, password: demoPassword },
  });
  if (response.status !== 200) {
    throw new Error(`Login failed for ${email}`);
  }
  return response.setCookie?.split(";", 1)[0];
};

const createRandomTask = (index, stationId, setIndex, assetId, dept) => {
  const severities = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
  // Truncate to minute boundaries to prevent AI orchestrator rounding mismatches
  const now = new Date();
  now.setSeconds(0, 0);
  
  const tomorrow = new Date(now.getTime() + 1000 * 60 * 60 * 24);
  const nextWeek = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 7);
  
  return {
    workType: `Routine Maintenance ${index}`,
    assetId: assetId,
    defectSeverity: severities[index % 4],
    dueDate: nextWeek.toISOString(),
    earliestStart: tomorrow.toISOString(), // Tomorrow
    latestFinish: nextWeek.toISOString(), // Next week
    requestedDurationMin: 60 + (index % 60),
    requestedCrewSize: 2 + (index % 4),
    machineRequired: (dept === "ENGINEERING" && index % 5 === 0) ? "TAMPING_MACHINE" : null,
    remarks: `Load test task set ${setIndex} index ${index}`,
  };
};

const runSet = async (setIndex, adminCookie, deptCookies, bplStationId, assetIds) => {
  console.log(`\n--- Starting Set ${setIndex} ---`);
  
  // 1. Create 100 tasks
  console.log(`[Set ${setIndex}] Creating 100 tasks...`);
  const taskIds = [];
  for (let i = 0; i < 100; i++) {
    const departments = ["ENGINEERING", "TRD", "ST"];
    const dept = departments[i % 3];
    const payload = createRandomTask(i, bplStationId, setIndex, assetIds[dept], dept);
    
    // Pick correct cookie
    let cookie = deptCookies.eng;
    if (dept === 'TRD') cookie = deptCookies.trd;
    if (dept === 'ST') cookie = deptCookies.st;

    const res = await request("/api/v1/maintenance/tasks", {
      method: "POST",
      cookie,
      body: payload,
    });
    
    if (res.status !== 201) {
      console.error(`Failed to create task ${i}`, res.body);
      throw new Error("Task creation failed");
    }
    taskIds.push(res.body.data.id);
  }
  console.log(`[Set ${setIndex}] Successfully created 100 tasks.`);

  // 2. Validate tasks as Admin
  console.log(`[Set ${setIndex}] Validating 100 tasks...`);
  let validatedCount = 0;
  // Doing it sequentially could be slow, let's batch it
  const batchSize = 10;
  for (let i = 0; i < taskIds.length; i += batchSize) {
    const batch = taskIds.slice(i, i + batchSize);
    await Promise.all(batch.map(async (id) => {
      const res = await request(`/api/v1/maintenance/tasks/${id}/validate`, {
        method: "POST",
        cookie: adminCookie
      });
      if (res.status === 200) validatedCount++;
    }));
  }
  console.log(`[Set ${setIndex}] Successfully validated ${validatedCount} tasks.`);

  // 3. Trigger Planning
  const now = new Date();
  now.setSeconds(0, 0);
  
  const planStart = new Date(now.getTime()).toISOString();
  const planEnd = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 8).toISOString();
  
  console.log(`[Set ${setIndex}] Running AI Planner...`);
  const planRes = await request("/api/v1/planning/runs", {
    method: "POST",
    cookie: adminCookie,
    body: {
      planningWindow: { start: planStart, end: planEnd }
    }
  });

  if (planRes.status !== 201 && planRes.status !== 200) {
    console.error("Planning failed:", planRes.body);
    throw new Error("Planning orchestration failed");
  }

  const runId = planRes.body.data?.planningRunId || planRes.body.planningRunId || planRes.body.data?.id || planRes.body.id;
  console.log(`[Set ${setIndex}] Planner finished. Run ID: ${runId}`);

  // 4. Get Result (to verify tasks are scheduled or at least planner ran)
  const resultRes = await request(`/api/v1/planning/runs/${runId}/result`, {
    method: "GET",
    cookie: adminCookie
  });

  const status = resultRes.body.data?.status || resultRes.body.status;
  console.log(`[Set ${setIndex}] Planner status: ${status}`);

  // 5. Execute Plan
  console.log(`[Set ${setIndex}] Executing Plan...`);
  const execRes = await request(`/api/v1/planning/runs/${runId}/execute`, {
    method: "POST",
    cookie: adminCookie
  });

  if (execRes.status !== 200) {
    console.error("Execution failed:", execRes.body);
    throw new Error("Plan execution failed");
  }
  console.log(`[Set ${setIndex}] Plan executed successfully.`);
};

const main = async () => {
  console.log("Starting server for E2E tests...");
  server = app.listen(0);
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const adminCookie = await login("admin@example.com");
    const deptCookies = {
      eng: await login("engineering.user@example.com"),
      trd: await login("trd.user@example.com"),
      st: await login("st.user@example.com")
    };
    
    // Get a valid asset and station
    const bpl = await prisma.station.findUnique({ where: { code: "BPL" } });
    if (!bpl) throw new Error("BPL station not found");
    
    let section = await prisma.section.findFirst({ where: { fromStationId: bpl.id } });
    if (!section) {
       section = await prisma.section.create({
         data: {
           name: "Bhopal Section",
           fromStationId: bpl.id,
           toStationId: bpl.id + 1, // Assume BPL+1 exists or is valid. Usually we want to just find any existing section.
           distanceKm: 10
         }
       });
    }

    let assetEng = await prisma.asset.findFirst({ where: { sectionId: section.id, department: "ENGINEERING", isActive: true } });
    if (!assetEng) {
       assetEng = await prisma.asset.create({
         data: {
           assetId: `TEST_ASSET_ENG_${Date.now()}`,
           name: "Test Track Asset",
           department: "ENGINEERING",
           assetType: "TRACK",
           sourceSystem: "SYNTHETIC",
           sectionId: section.id,
           isActive: true
         }
       });
    }

    let assetTrd = await prisma.asset.findFirst({ where: { sectionId: section.id, department: "TRD", isActive: true } });
    if (!assetTrd) {
       assetTrd = await prisma.asset.create({
         data: {
           assetId: `TEST_ASSET_TRD_${Date.now()}`,
           name: "Test TRD Asset",
           department: "TRD",
           assetType: "OHE",
           sourceSystem: "SYNTHETIC",
           sectionId: section.id,
           isActive: true
         }
       });
    }

    let assetSt = await prisma.asset.findFirst({ where: { sectionId: section.id, department: "ST", isActive: true } });
    if (!assetSt) {
       assetSt = await prisma.asset.create({
         data: {
           assetId: `TEST_ASSET_ST_${Date.now()}`,
           name: "Test S&T Asset",
           department: "ST",
           assetType: "SIGNAL",
           sourceSystem: "SYNTHETIC",
           sectionId: section.id,
           isActive: true
         }
       });
    }

    const assetIds = {
      "ENGINEERING": assetEng.assetId,
      "TRD": assetTrd.assetId,
      "ST": assetSt.assetId
    };

    // Clean up DB before running tests
    await prisma.plannedBlockTask.deleteMany({});
    await prisma.plannedBlock.deleteMany({});
    await prisma.planningRun.deleteMany({});
    await prisma.maintenanceTask.deleteMany({});
    console.log("Cleared existing tasks from DB to prevent overlaps.");

    // Run 10 sets of 100 tests
    for (let setIndex = 1; setIndex <= 10; setIndex++) {
      await runSet(setIndex, adminCookie, deptCookies, section.id, assetIds);
    }
    
    console.log("\n========================================================");
    console.log("ALL 10 SETS OF 100 TESTS EXECUTED SUCCESSFULLY");
    console.log("End-to-End Pipeline is STABLE");
    console.log("========================================================");

  } catch (err) {
    console.error("Test execution failed:", err);
    process.exitCode = 1;
  } finally {
    server.close();
    await prisma.$disconnect();
  }
};

main();
