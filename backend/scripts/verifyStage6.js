import app from "../src/app.js";
import prisma from "../src/config/prisma.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
const jwtSecret = process.env.JWT_SECRET;

if (!demoPassword || !jwtSecret) {
  throw new Error(
    "DEMO_USER_PASSWORD and JWT_SECRET are required for Stage 6 verification",
  );
}

const suffix = `${Date.now()}`;
const prefix = `S6TEST_${suffix}_`;
const taskIds = [];
let delhiAsset;
let delhiSection;
let delhiStations = [];
let secondTrdUser;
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

const expectStatus = async (status, path, options) => {
  const response = await request(path, options);
  check(
    response.status === status,
    `${options?.method || "GET"} ${path} returns ${status}`,
  );
  return response;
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

const futureDates = (offsetDays = 2) => {
  const earliestStart = new Date(Date.now() + offsetDays * 86400000);
  const latestFinish = new Date(earliestStart.getTime() + 3600000);
  const dueDate = new Date(latestFinish.getTime() + 86400000);
  return { earliestStart, latestFinish, dueDate };
};

const pastDates = () => ({
  earliestStart: new Date(Date.now() - 5 * 86400000),
  latestFinish: new Date(Date.now() - 4 * 86400000),
  dueDate: new Date(Date.now() - 3 * 86400000),
});

const apiTaskBody = (assetId, overrides = {}) => {
  const dates = futureDates();
  return {
    assetId,
    workType: `${prefix}API maintenance`,
    defectSeverity: "HIGH",
    dueDate: dates.dueDate.toISOString(),
    earliestStart: dates.earliestStart.toISOString(),
    latestFinish: dates.latestFinish.toISOString(),
    requestedDurationMin: 60,
    requestedCrewSize: 3,
    trafficBlockRequired: true,
    remarks: `${prefix}API verification`,
    ...overrides,
  };
};

const postTask = async (cookie, body, status = 201) => {
  const response = await expectStatus(status, "/api/v1/maintenance/tasks", {
    method: "POST",
    cookie,
    body,
  });
  if (status === 201) taskIds.push(response.body.data.id);
  return response;
};

const createFixtureTask = async ({
  asset,
  requester,
  controller,
  status = "PENDING",
  defectSeverity = "HIGH",
  dates = futureDates(),
  workType = `${prefix}Fixture maintenance`,
  taskSuffix = `${taskIds.length}`,
}) => {
  const workflow =
    status === "VALIDATED"
      ? {
          validatedAt: new Date(),
          validatedByUserId: controller.id,
        }
      : status === "CANCELLED"
        ? {
            cancelledAt: new Date(),
            cancelledByUserId: requester.id,
            cancellationReason: "Fixture cancellation",
          }
        : {};
  const task = await prisma.maintenanceTask.create({
    data: {
      taskId: `${prefix}${taskSuffix}`,
      assetId: asset.id,
      sectionId: asset.sectionId,
      department: asset.department,
      workType,
      defectSeverity,
      dueDate: dates.dueDate,
      earliestStart: dates.earliestStart,
      latestFinish: dates.latestFinish,
      requestedDurationMin: 60,
      requestedCrewSize: 2,
      trafficBlockRequired: true,
      status,
      sourceSystem: "USER_REQUEST",
      requestedByUserId: requester.id,
      ...workflow,
    },
  });
  taskIds.push(task.id);
  return task;
};

const items = (response) => response.body.data.items;

const isActiveOverdue = (task, now = new Date()) =>
  ["PENDING", "VALIDATED", "PLANNED", "APPROVED", "IN_PROGRESS"].includes(
    task.status,
  ) && new Date(task.dueDate) < now;

const expectedSummary = async (user) => {
  const all = await prisma.maintenanceTask.findMany({
    include: {
      section: { include: { fromStation: true, toStation: true } },
    },
  });
  const visible = all.filter((task) => {
    if (user.role === "ADMIN") return true;
    const divisionAllowed =
      task.section.fromStation.division === user.division &&
      task.section.toStation.division === user.division;
    const departmentAllowed =
      user.role === "CONTROLLER" || task.department === user.department;
    return divisionAllowed && departmentAllowed;
  });
  return {
    total: visible.length,
    pending: visible.filter(({ status }) => status === "PENDING").length,
    validated: visible.filter(({ status }) => status === "VALIDATED").length,
    overdue: visible.filter((task) => isActiveOverdue(task)).length,
    critical: visible.filter(
      ({ defectSeverity }) => defectSeverity === "CRITICAL",
    ).length,
  };
};

const main = async () => {
  server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  await expectStatus(200, "/");
  await expectStatus(200, "/api/v1/health");
  await expectStatus(401, "/api/v1/maintenance/tasks");
  await expectStatus(401, "/api/v1/maintenance/tasks/inbox/summary");

  const adminCookie = await login("admin@example.com");
  const controllerCookie = await login("controller@example.com");
  const engineeringCookie = await login("engineering.user@example.com");
  const stCookie = await login("st.user@example.com");
  const trdCookie = await login("trd.user@example.com");

  const users = Object.fromEntries(
    (
      await prisma.user.findMany({
        where: {
          email: {
            in: [
              "admin@example.com",
              "controller@example.com",
              "engineering.user@example.com",
              "st.user@example.com",
              "trd.user@example.com",
            ],
          },
        },
      })
    ).map((user) => [user.email, user]),
  );
  const adminUser = users["admin@example.com"];
  const controllerUser = users["controller@example.com"];
  const engineeringUser = users["engineering.user@example.com"];
  const stUser = users["st.user@example.com"];
  const trdUser = users["trd.user@example.com"];

  secondTrdUser = await prisma.user.create({
    data: {
      name: `${prefix}Second TRD User`,
      email: `${prefix.toLowerCase()}second@example.com`,
      passwordHash: trdUser.passwordHash,
      role: "DEPARTMENT_USER",
      department: "TRD",
      division: "Bhopal",
      zone: "WCR",
    },
  });

  const assets = Object.fromEntries(
    (
      await prisma.asset.findMany({
        where: {
          assetId: {
            in: [
              "ENG_TRACK_001",
              "ST_SIGNAL_014",
              "ST_POINT_MACHINE_015",
              "TRD_OHE_021",
              "TRD_INSULATOR_022",
              "TRD_OHE_023",
            ],
          },
        },
      })
    ).map((asset) => [asset.assetId, asset]),
  );

  const delhiOne = await prisma.station.create({
    data: {
      code: `S6${suffix.slice(-8)}A`,
      name: `${prefix}Delhi A`,
      division: "Delhi",
      zone: "NR",
    },
  });
  const delhiTwo = await prisma.station.create({
    data: {
      code: `S6${suffix.slice(-8)}B`,
      name: `${prefix}Delhi B`,
      division: "Delhi",
      zone: "NR",
    },
  });
  delhiStations = [delhiOne, delhiTwo];
  delhiSection = await prisma.section.create({
    data: {
      name: `${prefix}Delhi Section`,
      fromStationId: delhiOne.id,
      toStationId: delhiTwo.id,
      distanceKm: 10,
    },
  });
  delhiAsset = await prisma.asset.create({
    data: {
      assetId: `${prefix}DELHI_TRD`,
      name: `${prefix}Delhi OHE`,
      department: "TRD",
      assetType: "OHE",
      sectionId: delhiSection.id,
      sourceSystem: "TDMS",
      isActive: true,
    },
  });

  const trdPastPending = await createFixtureTask({
    asset: assets.TRD_OHE_021,
    requester: trdUser,
    controller: controllerUser,
    dates: pastDates(),
    defectSeverity: "CRITICAL",
    workType: `${prefix}Searchable Rail Grind`,
    taskSuffix: "TRD_PAST_PENDING",
  });
  const trdFuturePending = await createFixtureTask({
    asset: assets.TRD_INSULATOR_022,
    requester: trdUser,
    controller: controllerUser,
    taskSuffix: "TRD_FUTURE_PENDING",
  });
  const trdValidated = await createFixtureTask({
    asset: assets.TRD_OHE_023,
    requester: trdUser,
    controller: controllerUser,
    status: "VALIDATED",
    taskSuffix: "TRD_VALIDATED",
  });
  const trdCancelledPast = await createFixtureTask({
    asset: assets.TRD_OHE_021,
    requester: trdUser,
    controller: controllerUser,
    status: "CANCELLED",
    dates: pastDates(),
    taskSuffix: "TRD_CANCELLED",
  });
  const trdOtherOwner = await createFixtureTask({
    asset: assets.TRD_OHE_021,
    requester: secondTrdUser,
    controller: controllerUser,
    taskSuffix: "TRD_OTHER_OWNER",
  });
  const trdPlanned = await createFixtureTask({
    asset: assets.TRD_OHE_021,
    requester: trdUser,
    controller: controllerUser,
    status: "PLANNED",
    taskSuffix: "TRD_PLANNED",
  });
  const engineeringPending = await createFixtureTask({
    asset: assets.ENG_TRACK_001,
    requester: engineeringUser,
    controller: controllerUser,
    taskSuffix: "ENG_PENDING",
  });
  const stPending = await createFixtureTask({
    asset: assets.ST_SIGNAL_014,
    requester: stUser,
    controller: controllerUser,
    taskSuffix: "ST_PENDING",
  });
  const inactiveAssetTask = await createFixtureTask({
    asset: assets.ST_POINT_MACHINE_015,
    requester: stUser,
    controller: controllerUser,
    taskSuffix: "ST_INACTIVE",
  });
  const delhiTask = await createFixtureTask({
    asset: delhiAsset,
    requester: trdUser,
    controller: controllerUser,
    taskSuffix: "DELHI_PENDING",
  });

  const created = await postTask(
    trdCookie,
    apiTaskBody("TRD_OHE_021", {
      powerBlockRequired: true,
      towerWagonRequired: true,
    }),
  );
  check(created.body.data.status === "PENDING", "Stage 5 POST still creates PENDING");
  check(
    created.body.data.allowedActions.join(",") === "EDIT,CANCEL",
    "Creator receives EDIT and CANCEL for own PENDING task",
  );
  await postTask(
    trdCookie,
    apiTaskBody("TRD_OHE_021", { validatedAt: new Date().toISOString() }),
    400,
  );
  await postTask(
    trdCookie,
    apiTaskBody("TRD_OHE_021", { cancellationReason: "spoofed" }),
    400,
  );

  const trdList = await expectStatus(200, "/api/v1/maintenance/tasks?limit=100", {
    cookie: trdCookie,
  });
  check(
    items(trdList).every(
      (task) =>
        task.department === "TRD" &&
        task.section.fromStation.division === "Bhopal" &&
        task.section.toStation.division === "Bhopal",
    ),
    "TRD Department user sees only authorized TRD Bhopal tasks",
  );
  check(
    !items(trdList).some((task) => task.id === delhiTask.id),
    "Department Inbox excludes another division",
  );

  const pendingFilter = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?status=PENDING&limit=100",
    { cookie: trdCookie },
  );
  check(
    items(pendingFilter).every(({ status }) => status === "PENDING"),
    "status filter works",
  );
  const criticalFilter = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?defectSeverity=critical&limit=100",
    { cookie: trdCookie },
  );
  check(
    items(criticalFilter).every(
      ({ defectSeverity }) => defectSeverity === "CRITICAL",
    ),
    "defectSeverity filter works",
  );
  const overdueFilter = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?overdue=true&limit=100",
    { cookie: trdCookie },
  );
  check(
    items(overdueFilter).some((task) => task.id === trdPastPending.id),
    "overdue=true includes a past-due active task",
  );
  check(
    items(overdueFilter).every(
      (task) => task.isOverdue && task.overdueDays > 0,
    ),
    "overdue filter and derived fields use the same semantics",
  );
  const notOverdue = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?overdue=false&limit=100",
    { cookie: trdCookie },
  );
  check(
    items(notOverdue).every(
      (task) => task.isOverdue === false && task.overdueDays === 0,
    ),
    "overdue=false returns only non-overdue derived responses",
  );
  check(
    items(notOverdue).some((task) => task.id === trdCancelledPast.id),
    "past-due CANCELLED task is not overdue",
  );
  const mine = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?mine=true&limit=100",
    { cookie: trdCookie },
  );
  check(
    items(mine).every((task) => task.requestedByUserId === trdUser.id),
    "mine derives requester from authenticated user",
  );
  const sectionFilter = await expectStatus(
    200,
    `/api/v1/maintenance/tasks?sectionId=${assets.TRD_OHE_021.sectionId}`,
    { cookie: trdCookie },
  );
  check(
    items(sectionFilter).every(
      (task) => task.sectionId === assets.TRD_OHE_021.sectionId,
    ),
    "authorized sectionId filter works",
  );
  await expectStatus(403, "/api/v1/maintenance/tasks?department=ENGINEERING", {
    cookie: trdCookie,
  });
  await expectStatus(
    403,
    `/api/v1/maintenance/tasks?sectionId=${delhiSection.id}`,
    { cookie: trdCookie },
  );
  await expectStatus(
    403,
    `/api/v1/maintenance/tasks?assetId=${delhiAsset.assetId}`,
    { cookie: trdCookie },
  );

  const controllerList = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?limit=100",
    { cookie: controllerCookie },
  );
  check(
    ["ENGINEERING", "ST", "TRD"].every((department) =>
      items(controllerList).some((task) => task.department === department),
    ),
    "Controller sees every Department in the authorized division",
  );
  check(
    !items(controllerList).some((task) => task.id === delhiTask.id),
    "Controller cannot see another division",
  );
  for (const department of ["TRD", "ST", "ENGINEERING"]) {
    const filtered = await expectStatus(
      200,
      `/api/v1/maintenance/tasks?department=${department}&limit=100`,
      { cookie: controllerCookie },
    );
    check(
      items(filtered).every((task) => task.department === department),
      `Controller can filter ${department}`,
    );
  }
  await expectStatus(
    403,
    `/api/v1/maintenance/tasks?sectionId=${delhiSection.id}`,
    { cookie: controllerCookie },
  );

  const invalidQueries = [
    "status=UNKNOWN",
    "defectSeverity=UNKNOWN",
    "sectionId=abc",
    "assetId=%20%20",
    "overdue=random",
    "mine=random",
    "page=0",
    "limit=0",
    "limit=999999",
    "sortBy=status",
    "sortOrder=sideways",
    "dueFrom=not-a-date",
    "dueTo=not-a-date",
    "dueFrom=2026-02-30",
    "search=%20%20",
    "unknown=value",
  ];
  for (const query of invalidQueries) {
    await expectStatus(400, `/api/v1/maintenance/tasks?${query}`, {
      cookie: controllerCookie,
    });
  }
  await expectStatus(
    400,
    "/api/v1/maintenance/tasks?dueFrom=2026-09-10&dueTo=2026-09-01",
    { cookie: controllerCookie },
  );

  const pagination = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?page=1&limit=10",
    { cookie: controllerCookie },
  );
  const scopedTotal = (
    await expectedSummary(controllerUser)
  ).total;
  check(
    pagination.body.data.pagination.total === scopedTotal,
    "pagination total uses the exact scoped filter",
  );
  check(
    pagination.body.data.pagination.totalPages === Math.ceil(scopedTotal / 10),
    "pagination totalPages is correct",
  );
  const beyond = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?page=999999&limit=10",
    { cookie: controllerCookie },
  );
  check(items(beyond).length === 0, "page beyond records returns an empty array");

  const defaultSorted = items(controllerList);
  check(
    defaultSorted.every(
      (task, index) =>
        index === 0 ||
        new Date(defaultSorted[index - 1].dueDate) <= new Date(task.dueDate),
    ),
    "default sorting is dueDate ascending",
  );
  const createdSorted = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?sortBy=createdAt&sortOrder=desc&limit=100",
    { cookie: controllerCookie },
  );
  check(
    items(createdSorted).every(
      (task, index, all) =>
        index === 0 ||
        new Date(all[index - 1].createdAt) >= new Date(task.createdAt),
    ),
    "allowlisted createdAt sorting works",
  );

  const sourceFilter = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?sourceSystem=user_request&limit=100",
    { cookie: trdCookie },
  );
  check(
    items(sourceFilter).every(
      ({ sourceSystem }) => sourceSystem === "USER_REQUEST",
    ),
    "sourceSystem filter works",
  );
  const workTypeFilter = await expectStatus(
    200,
    `/api/v1/maintenance/tasks?workType=${encodeURIComponent("Searchable Rail")}`,
    { cookie: trdCookie },
  );
  check(
    items(workTypeFilter).some((task) => task.id === trdPastPending.id),
    "workType filter is case-insensitive and partial",
  );
  const dueFrom = new Date(Date.now() - 10 * 86400000).toISOString();
  const dueTo = new Date(Date.now() - 86400000).toISOString();
  const dateFilter = await expectStatus(
    200,
    `/api/v1/maintenance/tasks?dueFrom=${encodeURIComponent(dueFrom)}&dueTo=${encodeURIComponent(dueTo)}&limit=100`,
    { cookie: trdCookie },
  );
  check(
    items(dateFilter).every(
      (task) =>
        new Date(task.dueDate) >= new Date(dueFrom) &&
        new Date(task.dueDate) <= new Date(dueTo),
    ),
    "dueFrom and dueTo use inclusive range semantics",
  );

  const searchTaskId = await expectStatus(
    200,
    `/api/v1/maintenance/tasks?search=${trdPastPending.taskId}`,
    { cookie: trdCookie },
  );
  check(
    items(searchTaskId).some((task) => task.id === trdPastPending.id),
    "search matches taskId",
  );
  const searchWork = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?search=rail%20grind",
    { cookie: trdCookie },
  );
  check(
    items(searchWork).some((task) => task.id === trdPastPending.id),
    "search matches workType",
  );
  const searchAsset = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?search=OHE%20Span%20021&limit=100",
    { cookie: trdCookie },
  );
  check(items(searchAsset).length > 0, "search matches Asset name");
  const searchSection = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?search=Bhopal%20-%20Rani&limit=100",
    { cookie: controllerCookie },
  );
  check(items(searchSection).length > 0, "search matches real Section name");
  const combinedSearch = await expectStatus(
    200,
    `/api/v1/maintenance/tasks?search=${prefix}&status=PENDING&department=TRD&limit=100`,
    { cookie: controllerCookie },
  );
  check(
    items(combinedSearch).every(
      (task) =>
        task.status === "PENDING" &&
        task.department === "TRD" &&
        task.section.fromStation.division === "Bhopal",
    ),
    "search AND filters cannot bypass authorization",
  );

  const detail = await expectStatus(
    200,
    `/api/v1/maintenance/tasks/${trdFuturePending.id}`,
    { cookie: trdCookie },
  );
  check(Boolean(detail.body.data.requestedBy), "detail includes safe requester");
  check(
    Object.hasOwn(detail.body.data, "validatedAt") &&
      Object.hasOwn(detail.body.data, "cancelledAt"),
    "detail includes workflow metadata",
  );
  check(
    detail.body.data.allowedActions.join(",") === "EDIT,CANCEL",
    "detail allowedActions reflects creator ownership and PENDING status",
  );
  check(
    detail.body.data.isOverdue === false && detail.body.data.overdueDays === 0,
    "future PENDING task has zero derived overdue days",
  );
  const controllerDetail = await expectStatus(
    200,
    `/api/v1/maintenance/tasks/${trdFuturePending.id}`,
    { cookie: controllerCookie },
  );
  check(
    controllerDetail.body.data.allowedActions.join(",") === "VALIDATE",
    "Controller PENDING allowedActions contains only VALIDATE",
  );
  const adminDetail = await expectStatus(
    200,
    `/api/v1/maintenance/tasks/${engineeringPending.id}`,
    { cookie: adminCookie },
  );
  check(
    adminDetail.body.data.allowedActions.join(",") ===
      "EDIT,VALIDATE,CANCEL",
    "Admin PENDING allowedActions reflects administrative workflow access",
  );
  await expectStatus(403, `/api/v1/maintenance/tasks/${delhiTask.id}`, {
    cookie: controllerCookie,
  });

  await expectStatus(
    403,
    `/api/v1/maintenance/tasks/${trdFuturePending.id}/validate`,
    { method: "POST", cookie: trdCookie },
  );
  await expectStatus(
    403,
    `/api/v1/maintenance/tasks/${delhiTask.id}/validate`,
    { method: "POST", cookie: controllerCookie },
  );
  await expectStatus(400, "/api/v1/maintenance/tasks/not-an-id/validate", {
    method: "POST",
    cookie: controllerCookie,
  });
  await expectStatus(404, "/api/v1/maintenance/tasks/2147483647/validate", {
    method: "POST",
    cookie: controllerCookie,
  });
  const validation = await expectStatus(
    200,
    `/api/v1/maintenance/tasks/${trdFuturePending.id}/validate`,
    { method: "POST", cookie: controllerCookie },
  );
  check(validation.body.data.status === "VALIDATED", "Controller validates PENDING");
  check(Boolean(validation.body.data.validatedAt), "validatedAt is returned");
  check(
    validation.body.data.validatedByUserId === controllerUser.id,
    "validatedByUserId is Controller-derived",
  );
  check(
    validation.body.data.validatedBy.id === controllerUser.id,
    "safe validator metadata is nested",
  );
  check(
    validation.body.data.allowedActions.length === 0,
    "Controller has no Stage 6 action after validation",
  );
  const storedValidated = await prisma.maintenanceTask.findUnique({
    where: { id: trdFuturePending.id },
  });
  check(
    storedValidated.status === "VALIDATED" &&
      storedValidated.validatedAt &&
      storedValidated.validatedByUserId === controllerUser.id,
    "validation metadata persists",
  );
  const creatorValidatedDetail = await expectStatus(
    200,
    `/api/v1/maintenance/tasks/${trdFuturePending.id}`,
    { cookie: trdCookie },
  );
  check(
    creatorValidatedDetail.body.data.allowedActions.join(",") === "CANCEL",
    "creator receives CANCEL but not EDIT for own VALIDATED task",
  );
  await expectStatus(
    409,
    `/api/v1/maintenance/tasks/${trdFuturePending.id}/validate`,
    { method: "POST", cookie: controllerCookie },
  );
  await expectStatus(
    409,
    `/api/v1/maintenance/tasks/${trdCancelledPast.id}/validate`,
    { method: "POST", cookie: controllerCookie },
  );
  await expectStatus(
    409,
    `/api/v1/maintenance/tasks/${inactiveAssetTask.id}/validate`,
    { method: "POST", cookie: controllerCookie },
  );
  const invalidIntegrityTask = await createFixtureTask({
    asset: assets.ENG_TRACK_001,
    requester: engineeringUser,
    controller: controllerUser,
    taskSuffix: "INVALID_INTEGRITY",
  });
  await prisma.maintenanceTask.update({
    where: { id: invalidIntegrityTask.id },
    data: { requestedDurationMin: 0 },
  });
  await expectStatus(
    409,
    `/api/v1/maintenance/tasks/${invalidIntegrityTask.id}/validate`,
    { method: "POST", cookie: controllerCookie },
  );

  const atomicTask = await createFixtureTask({
    asset: assets.ENG_TRACK_001,
    requester: engineeringUser,
    controller: controllerUser,
    taskSuffix: "ATOMIC_VALIDATE",
  });
  await expectStatus(
    400,
    `/api/v1/maintenance/tasks/${atomicTask.id}/validate`,
    {
      method: "POST",
      cookie: controllerCookie,
      body: { status: "VALIDATED" },
    },
  );
  const atomicResponses = await Promise.all([
    request(`/api/v1/maintenance/tasks/${atomicTask.id}/validate`, {
      method: "POST",
      cookie: controllerCookie,
    }),
    request(`/api/v1/maintenance/tasks/${atomicTask.id}/validate`, {
      method: "POST",
      cookie: controllerCookie,
    }),
  ]);
  check(
    atomicResponses.map(({ status }) => status).sort().join(",") === "200,409",
    "concurrent validation permits exactly one atomic transition",
  );

  const patchPending = await createFixtureTask({
    asset: assets.TRD_OHE_021,
    requester: trdUser,
    controller: controllerUser,
    taskSuffix: "PATCH_PENDING",
  });
  const patched = await expectStatus(
    200,
    `/api/v1/maintenance/tasks/${patchPending.id}`,
    {
      method: "PATCH",
      cookie: trdCookie,
      body: { remarks: `${prefix}legitimate Stage 5 update` },
    },
  );
  check(
    patched.body.data.remarks === `${prefix}legitimate Stage 5 update`,
    "creator PATCH own PENDING remains supported",
  );
  const assetPatch = await expectStatus(
    200,
    `/api/v1/maintenance/tasks/${patchPending.id}`,
    {
      method: "PATCH",
      cookie: trdCookie,
      body: { assetId: "TRD_OHE_023" },
    },
  );
  check(
    assetPatch.body.data.assetId === assets.TRD_OHE_023.id &&
      assetPatch.body.data.sectionId === assets.TRD_OHE_023.sectionId,
    "legitimate PENDING Asset PATCH keeps Asset and Section synchronized",
  );
  await expectStatus(403, `/api/v1/maintenance/tasks/${engineeringPending.id}`, {
    method: "PATCH",
    cookie: controllerCookie,
    body: { requestedDurationMin: 30 },
  });
  await expectStatus(409, `/api/v1/maintenance/tasks/${trdFuturePending.id}`, {
    method: "PATCH",
    cookie: trdCookie,
    body: { requestedDurationMin: 30 },
  });
  await expectStatus(409, `/api/v1/maintenance/tasks/${trdCancelledPast.id}`, {
    method: "PATCH",
    cookie: trdCookie,
    body: { requestedDurationMin: 30 },
  });
  const protectedWorkflowFields = {
    status: "VALIDATED",
    validatedAt: new Date().toISOString(),
    validatedByUserId: controllerUser.id,
    cancelledAt: new Date().toISOString(),
    cancelledByUserId: adminUser.id,
    cancellationReason: "spoofed",
  };
  for (const [field, value] of Object.entries(protectedWorkflowFields)) {
    await expectStatus(400, `/api/v1/maintenance/tasks/${patchPending.id}`, {
      method: "PATCH",
      cookie: trdCookie,
      body: { [field]: value },
    });
  }

  const pendingCancel = await postTask(
    trdCookie,
    apiTaskBody("TRD_OHE_021", { powerBlockRequired: true }),
  );
  await expectStatus(
    400,
    `/api/v1/maintenance/tasks/${pendingCancel.body.data.id}/cancel`,
    { method: "POST", cookie: trdCookie, body: {} },
  );
  await expectStatus(
    400,
    `/api/v1/maintenance/tasks/${pendingCancel.body.data.id}/cancel`,
    { method: "POST", cookie: trdCookie, body: { reason: "   " } },
  );
  await expectStatus(
    400,
    `/api/v1/maintenance/tasks/${pendingCancel.body.data.id}/cancel`,
    { method: "POST", cookie: trdCookie, body: { reason: "x".repeat(501) } },
  );
  await expectStatus(400, "/api/v1/maintenance/tasks/not-an-id/cancel", {
    method: "POST",
    cookie: trdCookie,
    body: { reason: "valid reason" },
  });
  await expectStatus(404, "/api/v1/maintenance/tasks/2147483647/cancel", {
    method: "POST",
    cookie: trdCookie,
    body: { reason: "valid reason" },
  });
  const cancelledPending = await expectStatus(
    200,
    `/api/v1/maintenance/tasks/${pendingCancel.body.data.id}/cancel`,
    {
      method: "POST",
      cookie: trdCookie,
      body: { reason: "  Maintenance no longer required  " },
    },
  );
  check(cancelledPending.body.data.status === "CANCELLED", "creator cancels own PENDING");
  check(
    cancelledPending.body.data.cancellationReason ===
      "Maintenance no longer required",
    "cancellation reason is trimmed",
  );
  check(
    cancelledPending.body.data.cancelledByUserId === trdUser.id &&
      cancelledPending.body.data.cancelledAt &&
      cancelledPending.body.data.cancelledBy.id === trdUser.id,
    "cancellation metadata is requester-derived and safe",
  );
  await expectStatus(
    409,
    `/api/v1/maintenance/tasks/${pendingCancel.body.data.id}/cancel`,
    { method: "POST", cookie: trdCookie, body: { reason: "again" } },
  );

  const cancelledValidated = await expectStatus(
    200,
    `/api/v1/maintenance/tasks/${trdValidated.id}/cancel`,
    {
      method: "POST",
      cookie: trdCookie,
      body: { reason: "Cancelled after review" },
    },
  );
  check(
    cancelledValidated.body.data.status === "CANCELLED" &&
      cancelledValidated.body.data.validatedAt,
    "creator cancels own VALIDATED while validation metadata remains",
  );
  await expectStatus(403, `/api/v1/maintenance/tasks/${trdPastPending.id}/cancel`, {
    method: "POST",
    cookie: engineeringCookie,
    body: { reason: "not authorized" },
  });
  await expectStatus(403, `/api/v1/maintenance/tasks/${trdOtherOwner.id}/cancel`, {
    method: "POST",
    cookie: trdCookie,
    body: { reason: "not mine" },
  });
  await expectStatus(403, `/api/v1/maintenance/tasks/${trdPastPending.id}/cancel`, {
    method: "POST",
    cookie: controllerCookie,
    body: { reason: "Controller cannot cancel" },
  });
  const adminCancelled = await expectStatus(
    200,
    `/api/v1/maintenance/tasks/${engineeringPending.id}/cancel`,
    {
      method: "POST",
      cookie: adminCookie,
      body: { reason: "Administrative cancellation" },
    },
  );
  check(
    adminCancelled.body.data.cancelledByUserId === adminUser.id,
    "Admin can cancel with Admin-derived metadata",
  );
  await expectStatus(409, `/api/v1/maintenance/tasks/${trdPlanned.id}/cancel`, {
    method: "POST",
    cookie: trdCookie,
    body: { reason: "Planner state is protected" },
  });

  const atomicCancelTask = await createFixtureTask({
    asset: assets.TRD_OHE_021,
    requester: trdUser,
    controller: controllerUser,
    taskSuffix: "ATOMIC_CANCEL",
  });
  const atomicCancelResponses = await Promise.all([
    request(`/api/v1/maintenance/tasks/${atomicCancelTask.id}/cancel`, {
      method: "POST",
      cookie: trdCookie,
      body: { reason: "First concurrent cancellation" },
    }),
    request(`/api/v1/maintenance/tasks/${atomicCancelTask.id}/cancel`, {
      method: "POST",
      cookie: trdCookie,
      body: { reason: "Second concurrent cancellation" },
    }),
  ]);
  check(
    atomicCancelResponses.map(({ status }) => status).sort().join(",") ===
      "200,409",
    "concurrent cancellation permits exactly one atomic transition",
  );

  const overdueCancelled = await expectStatus(
    200,
    `/api/v1/maintenance/tasks/${trdPastPending.id}/cancel`,
    {
      method: "POST",
      cookie: trdCookie,
      body: { reason: "Overdue work no longer required" },
    },
  );
  check(
    overdueCancelled.body.data.isOverdue === false &&
      overdueCancelled.body.data.overdueDays === 0,
    "cancelling an overdue task clears derived overdue state",
  );
  const overdueAfterCancel = await expectStatus(
    200,
    "/api/v1/maintenance/tasks?overdue=true&limit=100",
    { cookie: trdCookie },
  );
  check(
    !items(overdueAfterCancel).some((task) => task.id === trdPastPending.id),
    "cancelled task disappears from overdue=true filter",
  );

  for (const [cookie, user, label] of [
    [trdCookie, trdUser, "TRD"],
    [engineeringCookie, engineeringUser, "Engineering"],
    [controllerCookie, controllerUser, "Controller"],
    [adminCookie, adminUser, "Admin"],
  ]) {
    const summary = await expectStatus(
      200,
      "/api/v1/maintenance/tasks/inbox/summary",
      { cookie },
    );
    const expected = await expectedSummary(user);
    check(
      JSON.stringify(summary.body.data) === JSON.stringify(expected),
      `${label} summary counts match exact authorized data`,
    );
  }
  await expectStatus(
    400,
    "/api/v1/maintenance/tasks/inbox/summary?department=TRD",
    { cookie: controllerCookie },
  );

  const persistedCancellation = await prisma.maintenanceTask.findUnique({
    where: { id: pendingCancel.body.data.id },
  });
  check(
    persistedCancellation.status === "CANCELLED" &&
      persistedCancellation.cancelledAt &&
      persistedCancellation.cancelledByUserId === trdUser.id &&
      persistedCancellation.cancellationReason ===
        "Maintenance no longer required",
    "cancellation metadata persists",
  );
  check(
    !Object.hasOwn(persistedCancellation, "overdueDays") &&
      !Object.hasOwn(persistedCancellation, "isOverdue"),
    "overdue values are never persisted",
  );

  await expectStatus(404, `/api/v1/maintenance/tasks/${patchPending.id}`, {
    method: "DELETE",
    cookie: adminCookie,
  });
  await expectStatus(200, "/api/v1/stations", { cookie: controllerCookie });
  await expectStatus(200, "/api/v1/sections", { cookie: controllerCookie });
  await expectStatus(200, "/api/v1/assets", { cookie: controllerCookie });
  await expectStatus(200, "/api/v1/auth/me", { cookie: controllerCookie });
  await expectStatus(404, "/api/v1/does-not-exist");

  console.log(`Stage 6 verification passed: ${checksPassed}/${checksPassed} checks`);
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
  if (secondTrdUser) {
    await prisma.user.deleteMany({ where: { id: secondTrdUser.id } });
  }
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
  await prisma.$disconnect();
}
