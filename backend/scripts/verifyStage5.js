import app from "../src/app.js";
import prisma from "../src/config/prisma.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
const jwtSecret = process.env.JWT_SECRET;

if (!demoPassword || !jwtSecret) {
  throw new Error(
    "DEMO_USER_PASSWORD and JWT_SECRET are required for Stage 5 verification",
  );
}

const suffix = `${Date.now()}`;
const prefix = `S5TEST_${suffix}_`;
const taskIds = [];
let delhiAsset;
let delhiSection;
let delhiStations = [];
let server;
let baseUrl;
let checksPassed = 0;

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const check = (condition, message) => {
  assert(condition, message);
  checksPassed += 1;
  console.log(`PASS ${checksPassed}: ${message}`);
};

const containsSensitiveField = (value) => {
  if (!value || typeof value !== "object") return false;
  if (
    Object.hasOwn(value, "password") ||
    Object.hasOwn(value, "passwordHash") ||
    Object.hasOwn(value, "token")
  ) {
    return true;
  }
  return Object.values(value).some(containsSensitiveField);
};

const request = async (
  path,
  { method = "GET", cookie, body, headers = {} } = {},
) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined && { "content-type": "application/json" }),
      ...(cookie && { cookie }),
      ...headers,
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  assert(!containsSensitiveField(data), `${method} ${path} exposed secrets`);
  return {
    status: response.status,
    body: data,
    setCookie:
      response.headers.getSetCookie?.()[0] || response.headers.get("set-cookie"),
  };
};

const cookiePair = (setCookie) => setCookie?.split(";", 1)[0];

const login = async (email) => {
  const response = await request("/api/v1/auth/login", {
    method: "POST",
    body: { email, password: demoPassword },
  });
  check(response.status === 200, `${email} can log in`);
  return cookiePair(response.setCookie);
};

const expectStatus = async (status, path, options) => {
  const response = await request(path, options);
  check(
    response.status === status,
    `${options?.method || "GET"} ${path} returns ${status}`,
  );
  return response;
};

const baseTask = (assetId, overrides = {}) => ({
  assetId,
  workType: `${prefix}Routine maintenance`,
  defectSeverity: "HIGH",
  dueDate: "2026-09-03T12:00:00.000Z",
  earliestStart: "2026-09-02T08:00:00.000Z",
  latestFinish: "2026-09-02T10:00:00.000Z",
  requestedDurationMin: 120,
  requestedCrewSize: 4,
  trafficBlockRequired: true,
  remarks: `${prefix}verification`,
  ...overrides,
});

const postTask = async (cookie, body, status = 201) => {
  const response = await expectStatus(status, "/api/v1/maintenance/tasks", {
    method: "POST",
    cookie,
    body,
  });
  if (status === 201) taskIds.push(response.body.data.id);
  return response;
};

const main = async () => {
  server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const root = await expectStatus(200, "/");
  check(root.body.success === true, "Stage 1 root response remains successful");
  await expectStatus(200, "/api/v1/health");
  const health = await prisma.$queryRaw`SELECT 1 AS value`;
  check(Number(health[0].value) === 1, "Stage 1 database connectivity works");

  const admin = await login("admin@example.com");
  const controller = await login("controller@example.com");
  const engineering = await login("engineering.user@example.com");
  const st = await login("st.user@example.com");
  const trd = await login("trd.user@example.com");
  await expectStatus(200, "/api/v1/auth/me", { cookie: engineering });
  await expectStatus(401, "/api/v1/maintenance/tasks");
  await postTask(undefined, baseTask("ENG_TRACK_001"), 401);
  await postTask(admin, baseTask("ENG_TRACK_001"), 403);
  await postTask(controller, baseTask("ENG_TRACK_001"), 403);

  const engineeringUser = await prisma.user.findUnique({
    where: { email: "engineering.user@example.com" },
  });
  const trdUser = await prisma.user.findUnique({
    where: { email: "trd.user@example.com" },
  });
  const engAsset = await prisma.asset.findUnique({
    where: { assetId: "ENG_TRACK_001" },
  });
  const engAlternate = await prisma.asset.findUnique({
    where: { assetId: "ENG_BRIDGE_003" },
  });

  const stationOne = await prisma.station.create({
    data: {
      code: `S5${suffix.slice(-8)}A`,
      name: `${prefix}Delhi A`,
      division: "Delhi",
      zone: "NR",
    },
  });
  const stationTwo = await prisma.station.create({
    data: {
      code: `S5${suffix.slice(-8)}B`,
      name: `${prefix}Delhi B`,
      division: "Delhi",
      zone: "NR",
    },
  });
  delhiStations = [stationOne, stationTwo];
  delhiSection = await prisma.section.create({
    data: {
      name: `${prefix}Delhi Section`,
      fromStationId: stationOne.id,
      toStationId: stationTwo.id,
      distanceKm: 10,
    },
  });
  delhiAsset = await prisma.asset.create({
    data: {
      assetId: `${prefix}TRD_ASSET`,
      name: `${prefix}Delhi OHE`,
      department: "TRD",
      assetType: "OHE",
      sectionId: delhiSection.id,
      sourceSystem: "TDMS",
      isActive: true,
    },
  });
  const delhiTask = await prisma.maintenanceTask.create({
    data: {
      taskId: `${prefix}TASK`,
      assetId: delhiAsset.id,
      sectionId: delhiSection.id,
      department: "TRD",
      workType: `${prefix}Delhi work`,
      defectSeverity: "LOW",
      dueDate: new Date("2026-09-03T12:00:00.000Z"),
      earliestStart: new Date("2026-09-02T08:00:00.000Z"),
      latestFinish: new Date("2026-09-02T09:00:00.000Z"),
      requestedDurationMin: 60,
      requestedByUserId: trdUser.id,
    },
  });
  taskIds.push(delhiTask.id);

  const engineeringCreate = await postTask(
    engineering,
    baseTask("ENG_TRACK_001", { machineRequired: "TAMPING_MACHINE" }),
  );
  const engineeringTask = engineeringCreate.body.data;
  check(engineeringTask.department === "ENGINEERING", "Department is user-derived");
  check(engineeringTask.sectionId === engAsset.sectionId, "Section is Asset-derived");
  check(engineeringTask.assetId === engAsset.id, "Canonical Asset ID resolves to DB FK");
  check(engineeringTask.asset.assetId === "ENG_TRACK_001", "Response nests public Asset ID");
  check(engineeringTask.requestedByUserId === engineeringUser.id, "Requester is user-derived");
  check(engineeringTask.status === "PENDING", "Initial status is PENDING");
  check(engineeringTask.sourceSystem === "USER_REQUEST", "Source is USER_REQUEST");
  check(Boolean(engineeringTask.section.fromStation), "Response nests Section stations");
  check(engineeringTask.machineRequired === "TAMPING_MACHINE", "Engineering machine is accepted");

  const stCreate = await postTask(
    st,
    baseTask("ST_SIGNAL_014", {
      workType: `${prefix}Signal maintenance`,
      disconnectionRequired: true,
      trafficBlockRequired: false,
    }),
  );
  check(stCreate.body.data.department === "ST", "S&T request is created");
  check(stCreate.body.data.disconnectionRequired === true, "S&T disconnection is accepted");

  const trdCreate = await postTask(
    trd,
    baseTask("TRD_OHE_021", {
      workType: `${prefix}OHE maintenance`,
      powerBlockRequired: true,
      towerWagonRequired: true,
    }),
  );
  const trdTask = trdCreate.body.data;
  check(trdTask.department === "TRD", "TRD request is created");
  check(trdTask.powerBlockRequired === true, "TRD power block is accepted");
  check(trdTask.towerWagonRequired === true, "TRD tower wagon is accepted");

  const requiredFields = [
    "assetId",
    "workType",
    "defectSeverity",
    "dueDate",
    "earliestStart",
    "latestFinish",
    "requestedDurationMin",
  ];
  for (const field of requiredFields) {
    const body = baseTask("ENG_TRACK_001");
    delete body[field];
    await postTask(engineering, body, 400);
  }

  await postTask(engineering, baseTask("UNKNOWN_ASSET"), 404);
  await postTask(st, baseTask("ST_POINT_MACHINE_015"), 400);
  await postTask(trd, baseTask("ENG_TRACK_001"), 403);
  await postTask(trd, baseTask(delhiAsset.assetId), 403);
  await postTask(
    engineering,
    baseTask("ENG_TRACK_001", {
      earliestStart: "2026-09-02T10:00:00.000Z",
      latestFinish: "2026-09-02T10:00:00.000Z",
    }),
    400,
  );
  await postTask(
    engineering,
    baseTask("ENG_TRACK_001", {
      latestFinish: "2026-09-04T10:00:00.000Z",
    }),
    400,
  );
  await postTask(
    engineering,
    baseTask("ENG_TRACK_001", { dueDate: "not-a-date" }),
    400,
  );

  for (const requestedDurationMin of [0, -1, 1.5, "two hours"]) {
    await postTask(
      engineering,
      baseTask("ENG_TRACK_001", { requestedDurationMin }),
      400,
    );
  }
  for (const requestedCrewSize of [0, -1, 1.5]) {
    await postTask(
      engineering,
      baseTask("ENG_TRACK_001", { requestedCrewSize }),
      400,
    );
  }
  await postTask(
    engineering,
    baseTask("ENG_TRACK_001", { trafficBlockRequired: "true" }),
    400,
  );
  await postTask(
    engineering,
    baseTask("ENG_TRACK_001", { towerWagonRequired: true }),
    400,
  );
  await postTask(
    st,
    baseTask("ST_SIGNAL_014", { powerBlockRequired: true }),
    400,
  );
  await postTask(
    trd,
    baseTask("TRD_OHE_021", { machineRequired: "TAMPING_MACHINE" }),
    400,
  );

  const protectedFields = {
    department: "TRD",
    sectionId: 999,
    requestedByUserId: 999,
    sourceSystem: "TMS",
    status: "COMPLETED",
    taskId: "SPOOFED",
  };
  for (const [field, value] of Object.entries(protectedFields)) {
    await postTask(
      engineering,
      baseTask("ENG_TRACK_001", { [field]: value }),
      400,
    );
  }
  await postTask(
    engineering,
    baseTask("ENG_TRACK_001", { priorityScore: 99 }),
    400,
  );

  const engineeringList = await expectStatus(200, "/api/v1/maintenance/tasks", {
    cookie: engineering,
  });
  check(
    engineeringList.body.data.items.every(
      (task) => task.department === "ENGINEERING",
    ),
    "Department user list contains only its Department",
  );
  check(
    engineeringList.body.data.items.every(
      (task) =>
        task.section.fromStation.division === "Bhopal" &&
        task.section.toStation.division === "Bhopal",
    ),
    "Department user list stays in division scope",
  );
  const controllerList = await expectStatus(200, "/api/v1/maintenance/tasks", {
    cookie: controller,
  });
  check(
    ["ENGINEERING", "ST", "TRD"].every((department) =>
      controllerList.body.data.items.some(
        (task) => task.department === department,
      ),
    ),
    "Controller sees all Departments in its scope",
  );
  check(
    !controllerList.body.data.items.some((task) => task.id === delhiTask.id),
    "Controller list excludes another division",
  );
  const adminList = await expectStatus(200, "/api/v1/maintenance/tasks", {
    cookie: admin,
  });
  check(
    adminList.body.data.items.some((task) => task.id === delhiTask.id),
    "Admin list includes permitted cross-division data",
  );
  const assetFilter = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?assetId=eng_track_001",
    { cookie: engineering },
  );
  check(
    assetFilter.body.data.items.every(
      (task) => task.asset.assetId === "ENG_TRACK_001",
    ),
    "assetId filter uses canonical public Asset ID",
  );
  const sectionFilter = await expectStatus(
    200,
    `/api/v1/maintenance/tasks?sectionId=${engAsset.sectionId}`,
    { cookie: controller },
  );
  check(
    sectionFilter.body.data.items.every(
      (task) => task.sectionId === engAsset.sectionId,
    ),
    "sectionId list filter works",
  );
  const statusFilter = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?status=pending",
    { cookie: controller },
  );
  check(
    statusFilter.body.data.items.every((task) => task.status === "PENDING"),
    "status list filter works",
  );
  await expectStatus(400, "/api/v1/maintenance/tasks?status=UNKNOWN", {
    cookie: controller,
  });
  await expectStatus(400, "/api/v1/maintenance/tasks?sectionId=bad", {
    cookie: controller,
  });
  const departmentFilter = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?department=TRD",
    {
      cookie: controller,
    },
  );
  check(
    departmentFilter.body.data.items.every(
      (task) => task.department === "TRD",
    ),
    "Stage 6 Controller department filter remains scoped",
  );
  await expectStatus(
    403,
    `/api/v1/maintenance/tasks?sectionId=${delhiSection.id}`,
    { cookie: controller },
  );

  const byId = await expectStatus(
    200,
    `/api/v1/maintenance/tasks/${engineeringTask.id}`,
    { cookie: engineering },
  );
  check(Boolean(byId.body.data.asset), "GET by ID nests Asset");
  check(Boolean(byId.body.data.section), "GET by ID nests Section");
  check(Boolean(byId.body.data.requestedBy), "GET by ID nests safe requester");
  await expectStatus(403, `/api/v1/maintenance/tasks/${engineeringTask.id}`, {
    cookie: trd,
  });
  await expectStatus(403, `/api/v1/maintenance/tasks/${delhiTask.id}`, {
    cookie: controller,
  });
  await expectStatus(400, "/api/v1/maintenance/tasks/not-an-id", {
    cookie: engineering,
  });
  await expectStatus(404, "/api/v1/maintenance/tasks/2147483647", {
    cookie: engineering,
  });

  const patch = await expectStatus(
    200,
    `/api/v1/maintenance/tasks/${engineeringTask.id}`,
    {
      method: "PATCH",
      cookie: engineering,
      body: { remarks: `${prefix}updated`, requestedDurationMin: 90 },
    },
  );
  check(patch.body.data.remarks === `${prefix}updated`, "Own PENDING task is editable");
  await expectStatus(403, `/api/v1/maintenance/tasks/${trdTask.id}`, {
    method: "PATCH",
    cookie: engineering,
    body: { remarks: "forbidden" },
  });
  await expectStatus(403, `/api/v1/maintenance/tasks/${engineeringTask.id}`, {
    method: "PATCH",
    cookie: controller,
    body: { remarks: "forbidden" },
  });
  await expectStatus(400, `/api/v1/maintenance/tasks/${engineeringTask.id}`, {
    method: "PATCH",
    cookie: engineering,
    body: { requestedDurationMin: 0 },
  });
  await expectStatus(400, `/api/v1/maintenance/tasks/${engineeringTask.id}`, {
    method: "PATCH",
    cookie: engineering,
    body: { earliestStart: "2026-09-02T11:00:00.000Z" },
  });
  await expectStatus(403, `/api/v1/maintenance/tasks/${engineeringTask.id}`, {
    method: "PATCH",
    cookie: engineering,
    body: { assetId: delhiAsset.assetId },
  });
  const assetChange = await expectStatus(
    200,
    `/api/v1/maintenance/tasks/${engineeringTask.id}`,
    {
      method: "PATCH",
      cookie: engineering,
      body: { assetId: "ENG_BRIDGE_003" },
    },
  );
  check(assetChange.body.data.assetId === engAlternate.id, "PATCH updates Asset DB FK");
  check(
    assetChange.body.data.sectionId === engAlternate.sectionId,
    "PATCH Asset change atomically updates sectionId",
  );
  check(
    assetChange.body.data.asset.assetId === "ENG_BRIDGE_003",
    "PATCH response contains changed public Asset ID",
  );
  for (const [field, value] of Object.entries(protectedFields)) {
    await expectStatus(400, `/api/v1/maintenance/tasks/${engineeringTask.id}`, {
      method: "PATCH",
      cookie: engineering,
      body: { [field]: value },
    });
  }
  await expectStatus(400, `/api/v1/maintenance/tasks/${engineeringTask.id}`, {
    method: "PATCH",
    cookie: engineering,
    body: {},
  });
  await expectStatus(200, `/api/v1/maintenance/tasks/${trdTask.id}`, {
    method: "PATCH",
    cookie: admin,
    body: { remarks: `${prefix}admin edit` },
  });
  await prisma.maintenanceTask.update({
    where: { id: engineeringTask.id },
    data: { status: "VALIDATED" },
  });
  await expectStatus(409, `/api/v1/maintenance/tasks/${engineeringTask.id}`, {
    method: "PATCH",
    cookie: engineering,
    body: { remarks: "too late" },
  });
  await expectStatus(404, `/api/v1/maintenance/tasks/${engineeringTask.id}`, {
    method: "DELETE",
    cookie: admin,
  });

  const stored = await prisma.maintenanceTask.findUnique({
    where: { id: engineeringTask.id },
  });
  check(!Object.hasOwn(stored, "overdueDays"), "overdueDays is not stored");
  check(stored.department === "ENGINEERING", "Stored Department was not spoofed");
  check(stored.requestedByUserId === engineeringUser.id, "Stored requester was not spoofed");
  check(stored.sourceSystem === "USER_REQUEST", "Stored source was not spoofed");

  const stations = await expectStatus(200, "/api/v1/stations", {
    cookie: controller,
  });
  check(Array.isArray(stations.body.data), "Stage 2 Stations endpoint remains available");
  const sections = await expectStatus(200, "/api/v1/sections", {
    cookie: controller,
  });
  check(Array.isArray(sections.body.data), "Stage 2 Sections endpoint remains available");
  const assets = await expectStatus(200, "/api/v1/assets", {
    cookie: controller,
  });
  check(Array.isArray(assets.body.data), "Stage 4 Assets endpoint remains available");
  await expectStatus(404, "/api/v1/does-not-exist");

  console.log(`Stage 5 verification passed: ${checksPassed}/${checksPassed} checks`);
};

try {
  await main();
} finally {
  if (taskIds.length) {
    await prisma.maintenanceTask.deleteMany({ where: { id: { in: taskIds } } });
  }
  await prisma.maintenanceTask.deleteMany({
    where: { taskId: { startsWith: prefix } },
  });
  if (delhiAsset) {
    await prisma.asset.deleteMany({ where: { id: delhiAsset.id } });
  }
  if (delhiSection) {
    await prisma.section.deleteMany({ where: { id: delhiSection.id } });
  }
  if (delhiStations.length) {
    await prisma.station.deleteMany({
      where: { id: { in: delhiStations.map(({ id }) => id) } },
    });
  }
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
  await prisma.$disconnect();
}
