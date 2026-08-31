import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";
import { getNextAvailableAt } from "../src/utils/resourceValidation.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
const jwtSecret = process.env.JWT_SECRET;

if (!demoPassword || !jwtSecret) {
  throw new Error(
    "DEMO_USER_PASSWORD and JWT_SECRET are required for Stage 8 verification",
  );
}

const suffix = `${Date.now()}`;
const prefix = `S8TEST_${suffix}_`;
let sequence = 0;
let checksPassed = 0;
let server;
let baseUrl;
let delhiStations = [];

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

const withQuery = (path, values) => {
  const query = new URLSearchParams(
    Object.entries(values).map(([key, value]) => [key, String(value)]),
  );
  return `${path}?${query}`;
};

const resourcePath = "/api/v1/resources";
const items = (response) => response.body.data.items;
const resourceIds = (response) => items(response).map(({ id }) => id);

const resourceBody = (baseStationId, overrides = {}) => {
  sequence += 1;
  return {
    resourceId: `${prefix}RESOURCE_${sequence}`,
    name: `${prefix}Verification Resource ${sequence}`,
    resourceType: "MAINTENANCE_CREW",
    department: "ENGINEERING",
    baseStationId,
    currentStationId: baseStationId,
    skills: ["TRACK_MAINTENANCE"],
    capacity: 4,
    status: "AVAILABLE",
    isActive: true,
    source: "SYNTHETIC",
    ...overrides,
  };
};

const postResource = (cookie, body, status = 201) =>
  expectStatus(status, resourcePath, { method: "POST", cookie, body });

const availabilityPath = (resourceId) =>
  `${resourcePath}/${resourceId}/availability`;

const postAvailability = (cookie, resourceId, body, status = 201) =>
  expectStatus(status, availabilityPath(resourceId), {
    method: "POST",
    cookie,
    body,
  });

const availabilityBody = (overrides = {}) => ({
  availableFrom: "2099-01-01T01:00:00.000Z",
  availableTo: "2099-01-01T03:00:00.000Z",
  note: "Verification availability",
  ...overrides,
});

const verifyResourceListValidation = async (cookie) => {
  const cases = [
    [{ page: 0 }, "page=0"],
    [{ limit: 0 }, "limit=0"],
    [{ limit: 101 }, "limit above maximum"],
    [{ resourceType: "TRAIN" }, "invalid resourceType"],
    [{ department: "OPERATIONS" }, "invalid department"],
    [{ baseStationId: "abc" }, "invalid baseStationId"],
    [{ currentStationId: 0 }, "invalid currentStationId"],
    [{ status: "BROKEN" }, "invalid status"],
    [{ isActive: "yes" }, "invalid isActive"],
    [{ search: "   " }, "blank search"],
    [{ sortBy: "skills" }, "unsupported sortBy"],
    [{ sortOrder: "sideways" }, "unsupported sortOrder"],
    [{ unknown: "value" }, "unsupported filter"],
  ];

  for (const [query, label] of cases) {
    await expectStatus(400, withQuery(resourcePath, query), { cookie });
    check(true, `resource list rejects ${label}`);
  }
};

const main = async () => {
  server = app.listen(0);
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const [adminCookie, controllerCookie, engineeringCookie, stCookie, trdCookie] =
    await Promise.all([
      login("admin@example.com"),
      login("controller@example.com"),
      login("engineering.user@example.com"),
      login("st.user@example.com"),
      login("trd.user@example.com"),
    ]);

  const [bpl, rkmp] = await Promise.all([
    prisma.station.findUnique({ where: { code: "BPL" } }),
    prisma.station.findUnique({ where: { code: "RKMP" } }),
  ]);
  assert(bpl && rkmp, "BPL and RKMP seed stations are required");

  delhiStations = await Promise.all([
    prisma.station.create({
      data: {
        code: `R${suffix.slice(-5)}A`,
        name: `${prefix}Delhi Resource Base`,
        division: "Delhi",
        zone: "NR",
      },
    }),
    prisma.station.create({
      data: {
        code: `R${suffix.slice(-5)}B`,
        name: `${prefix}Delhi Resource Current`,
        division: "Delhi",
        zone: "NR",
      },
    }),
  ]);

  const outsideResource = await prisma.resource.create({
    data: {
      resourceId: `${prefix}OUTSIDE_RESOURCE`,
      name: `${prefix}Delhi resource currently in Bhopal`,
      resourceType: "MAINTENANCE_CREW",
      department: "TRD",
      baseStationId: delhiStations[0].id,
      currentStationId: bpl.id,
      skills: ["OHE_MAINTENANCE"],
      capacity: 5,
      status: "AVAILABLE",
      source: "SYNTHETIC",
    },
  });
  const outsideAvailability = await prisma.resourceAvailability.create({
    data: {
      resourceId: outsideResource.id,
      availableFrom: new Date("2099-02-01T01:00:00.000Z"),
      availableTo: new Date("2099-02-01T03:00:00.000Z"),
      note: "Outside scope interval",
    },
  });

  await expectStatus(401, resourcePath);
  await expectStatus(401, `${resourcePath}/1`);
  await postResource(
    engineeringCookie,
    resourceBody(bpl.id),
    403,
  );
  await postResource(controllerCookie, resourceBody(bpl.id), 403);

  const engineeringCrewBody = resourceBody(bpl.id, {
    resourceId: `${prefix}ENG_CREW`,
    name: `${prefix}Engineering Alpha Crew`,
    skills: [" track_inspection ", "TRACK_INSPECTION", " rail_welding "],
    capacity: 10,
  });
  const engineeringCrew = await postResource(adminCookie, engineeringCrewBody);
  check(
    engineeringCrew.body.data.resourceId === `${prefix}ENG_CREW` &&
      engineeringCrew.body.data.skills.join(",") ===
        "TRACK_INSPECTION,RAIL_WELDING",
    "Engineering crew resource ID and skills are normalized",
  );
  check(
    engineeringCrew.body.data.baseStation.code === "BPL" &&
      engineeringCrew.body.data.currentStation.code === "BPL" &&
      engineeringCrew.body.data.nextAvailableAt === null,
    "Resource response nests stations and derives null nextAvailableAt",
  );

  const validBodies = [
    resourceBody(bpl.id, {
      resourceId: `${prefix}ST_CREW`,
      name: `${prefix}Signal Crew`,
      department: "ST",
      capacity: 6,
      skills: ["SIGNAL_MAINTENANCE"],
    }),
    resourceBody(bpl.id, {
      resourceId: `${prefix}TRD_CREW`,
      name: `${prefix}TRD Crew`,
      department: "TRD",
      capacity: 8,
      skills: ["OHE_MAINTENANCE"],
    }),
    resourceBody(bpl.id, {
      resourceId: `${prefix}TM`,
      name: `${prefix}Tamping Machine`,
      resourceType: "TAMPING_MACHINE",
      department: "ENGINEERING",
      capacity: 1,
      skills: ["TRACK_TAMPING"],
    }),
    resourceBody(bpl.id, {
      resourceId: `${prefix}BCM`,
      name: `${prefix}Ballast Cleaning Machine`,
      resourceType: "BCM",
      department: "ENGINEERING",
      capacity: 1,
      skills: ["BALLAST_CLEANING"],
      status: "UNDER_MAINTENANCE",
    }),
    resourceBody(bpl.id, {
      resourceId: `${prefix}TW`,
      name: `${prefix}Tower Wagon`,
      resourceType: "TOWER_WAGON",
      department: "TRD",
      capacity: 1,
      skills: ["OHE_MAINTENANCE"],
    }),
  ];
  const validCreated = [];
  for (const body of validBodies) {
    validCreated.push(await postResource(adminCookie, body));
  }
  const [createdStCrew, createdTrdCrew, createdTm, createdBcm, createdTw] =
    validCreated;
  check(
    [createdStCrew, createdTrdCrew, createdTm, createdBcm, createdTw].every(
      (response) => response.body.data.id,
    ),
    "S&T crew, TRD crew, Tamping Machine, BCM, and Tower Wagon are created",
  );

  const sharedResource = await postResource(
    adminCookie,
    resourceBody(bpl.id, {
      resourceId: `${prefix}SHARED_CREW`,
      name: `${prefix}Shared Emergency Crew`,
      department: null,
      skills: [],
      capacity: 3,
    }),
  );
  check(
    sharedResource.body.data.department === null,
    "shared maintenance crew supports null department",
  );
  const inactiveResource = await postResource(
    adminCookie,
    resourceBody(bpl.id, {
      resourceId: `${prefix}INACTIVE_CREW`,
      name: `${prefix}Inactive Crew`,
      isActive: false,
      status: "OUT_OF_SERVICE",
    }),
  );
  const remoteCurrentResource = await postResource(
    adminCookie,
    resourceBody(bpl.id, {
      resourceId: `${prefix}REMOTE_CURRENT`,
      name: `${prefix}Bhopal-owned Crew in Delhi`,
      currentStationId: delhiStations[1].id,
    }),
  );

  const missingResourceId = resourceBody(bpl.id);
  delete missingResourceId.resourceId;
  await postResource(adminCookie, missingResourceId, 400);
  await postResource(
    adminCookie,
    { ...engineeringCrewBody, resourceId: ` ${prefix.toLowerCase()}eng_crew ` },
    409,
  );
  const missingBase = resourceBody(bpl.id);
  delete missingBase.baseStationId;
  await postResource(adminCookie, missingBase, 400);

  const invalidResourceCases = [
    [{ resourceType: "LOCOMOTIVE" }, 400, "invalid resourceType"],
    [{ baseStationId: 2147483647 }, 404, "nonexistent base station"],
    [{ currentStationId: 2147483647 }, 404, "nonexistent current station"],
    [{ capacity: 0 }, 400, "zero capacity"],
    [{ capacity: -1 }, 400, "negative capacity"],
    [{ capacity: 1.5 }, 400, "decimal capacity"],
    [{ status: "BROKEN" }, 400, "invalid status"],
    [
      { resourceType: "TOWER_WAGON", department: "ENGINEERING" },
      400,
      "Tower Wagon Engineering contradiction",
    ],
    [
      { resourceType: "BCM", department: "TRD" },
      400,
      "BCM TRD contradiction",
    ],
    [
      { resourceType: "TAMPING_MACHINE", department: "ST" },
      400,
      "Tamping Machine ST contradiction",
    ],
    [{ skills: "TRACK" }, 400, "non-array skills"],
    [{ skills: ["TRACK", "  "] }, 400, "blank skill"],
    [{ skills: ["TRACK", 5] }, 400, "non-string skill"],
    [{ department: "OPERATIONS" }, 400, "invalid department"],
    [{ source: "CSV" }, 400, "invalid source"],
    [{ isActive: "true" }, 400, "non-boolean isActive"],
    [{ resourceId: "   " }, 400, "blank resourceId"],
    [{ unsupported: true }, 400, "unknown resource field"],
  ];
  for (const [overrides, status, label] of invalidResourceCases) {
    await postResource(adminCookie, resourceBody(bpl.id, overrides), status);
    check(true, `${label} is rejected`);
  }

  const trdList = await expectStatus(
    200,
    withQuery(resourcePath, { limit: 100 }),
    { cookie: trdCookie },
  );
  check(
    items(trdList).every(
      (resource) =>
        ["TRD", null].includes(resource.department) &&
        resource.baseStation.division === "Bhopal" &&
        resource.isActive,
    ),
    "TRD list contains only active TRD/shared Bhopal resources",
  );
  check(
    resourceIds(trdList).includes(sharedResource.body.data.id) &&
      resourceIds(trdList).includes(createdTrdCrew.body.data.id) &&
      !resourceIds(trdList).includes(engineeringCrew.body.data.id),
    "TRD user sees own/shared resources but not Engineering-only resources",
  );

  const engineeringList = await expectStatus(
    200,
    withQuery(resourcePath, { limit: 100 }),
    { cookie: engineeringCookie },
  );
  check(
    items(engineeringList).every(
      (resource) =>
        ["ENGINEERING", null].includes(resource.department) &&
        resource.baseStation.division === "Bhopal" &&
        resource.isActive,
    ),
    "Engineering list contains only active Engineering/shared Bhopal resources",
  );
  check(
    resourceIds(engineeringList).includes(remoteCurrentResource.body.data.id) &&
      !resourceIds(engineeringList).includes(outsideResource.id),
    "base station grants scope while current station never broadens or restricts it",
  );

  const controllerList = await expectStatus(
    200,
    withQuery(resourcePath, { search: prefix, limit: 100 }),
    { cookie: controllerCookie },
  );
  check(
    ["ENGINEERING", "ST", "TRD", null].every((department) =>
      items(controllerList).some((resource) => resource.department === department),
    ) && !resourceIds(controllerList).includes(outsideResource.id),
    "Controller sees every department and shared resources only in Bhopal",
  );
  await expectStatus(
    403,
    withQuery(resourcePath, { department: "ENGINEERING" }),
    { cookie: trdCookie },
  );
  await expectStatus(
    200,
    withQuery(resourcePath, { department: "TRD", limit: 100 }),
    { cookie: controllerCookie },
  );
  await expectStatus(
    403,
    withQuery(resourcePath, { baseStationId: delhiStations[0].id }),
    { cookie: controllerCookie },
  );
  const remoteCurrentFilter = await expectStatus(
    200,
    withQuery(resourcePath, {
      currentStationId: delhiStations[1].id,
      search: prefix,
      limit: 100,
    }),
    { cookie: engineeringCookie },
  );
  check(
    resourceIds(remoteCurrentFilter).includes(remoteCurrentResource.body.data.id),
    "currentStation filter does not override base-station authorization",
  );

  const typeFilter = await expectStatus(
    200,
    withQuery(resourcePath, {
      resourceType: "TOWER_WAGON",
      search: prefix,
      limit: 100,
    }),
    { cookie: controllerCookie },
  );
  check(
    items(typeFilter).length === 1 &&
      items(typeFilter)[0].id === createdTw.body.data.id,
    "resourceType filter works",
  );
  const statusFilter = await expectStatus(
    200,
    withQuery(resourcePath, {
      status: "UNDER_MAINTENANCE",
      search: prefix,
      limit: 100,
    }),
    { cookie: controllerCookie },
  );
  check(
    items(statusFilter).length === 1 &&
      items(statusFilter)[0].id === createdBcm.body.data.id,
    "resource status filter works",
  );
  const baseFilter = await expectStatus(
    200,
    withQuery(resourcePath, {
      baseStationId: bpl.id,
      search: `${prefix}ENG_CREW`,
      limit: 100,
    }),
    { cookie: engineeringCookie },
  );
  check(
    resourceIds(baseFilter).includes(engineeringCrew.body.data.id),
    "baseStationId filter works",
  );
  for (const [search, label] of [
    [`${prefix}ENG_CREW`, "resourceId"],
    ["engineering alpha", "name"],
  ]) {
    const response = await expectStatus(
      200,
      withQuery(resourcePath, { search, limit: 100 }),
      { cookie: controllerCookie },
    );
    check(
      resourceIds(response).includes(engineeringCrew.body.data.id),
      `case-insensitive search matches ${label}`,
    );
  }

  const nonAdminInactive = await expectStatus(
    200,
    withQuery(resourcePath, { search: `${prefix}INACTIVE`, limit: 100 }),
    { cookie: controllerCookie },
  );
  check(
    !resourceIds(nonAdminInactive).includes(inactiveResource.body.data.id),
    "non-Admin default list excludes inactive resources",
  );
  await expectStatus(
    403,
    withQuery(resourcePath, { isActive: false }),
    { cookie: controllerCookie },
  );
  const adminInactive = await expectStatus(
    200,
    withQuery(resourcePath, {
      isActive: false,
      search: `${prefix}INACTIVE`,
      limit: 100,
    }),
    { cookie: adminCookie },
  );
  check(
    resourceIds(adminInactive).includes(inactiveResource.body.data.id),
    "Admin can explicitly query inactive resources",
  );

  const paged = await expectStatus(
    200,
    withQuery(resourcePath, {
      search: prefix,
      page: 2,
      limit: 3,
      sortBy: "resourceId",
      sortOrder: "desc",
    }),
    { cookie: adminCookie },
  );
  const expectedPrefixCount = await prisma.resource.count({
    where: { resourceId: { startsWith: prefix } },
  });
  check(
    paged.body.data.pagination.page === 2 &&
      paged.body.data.pagination.limit === 3 &&
      paged.body.data.pagination.total === expectedPrefixCount &&
      paged.body.data.pagination.totalPages ===
        Math.ceil(expectedPrefixCount / 3) &&
      items(paged).length === 3,
    "resource pagination uses exact filters and total count",
  );
  check(
    items(paged)[0].resourceId > items(paged)[1].resourceId,
    "resource sorting uses the safe resourceId allowlist",
  );
  const defaultList = await expectStatus(200, resourcePath, {
    cookie: controllerCookie,
  });
  check(
    defaultList.body.data.pagination.page === 1 &&
      defaultList.body.data.pagination.limit === 20,
    "resource pagination defaults to page 1 and limit 20",
  );

  const resourceById = await expectStatus(
    200,
    `${resourcePath}/${engineeringCrew.body.data.id}`,
    { cookie: engineeringCookie },
  );
  check(
    resourceById.body.data.resourceId === `${prefix}ENG_CREW`,
    "authorized Resource GET-by-ID succeeds",
  );
  await expectStatus(400, `${resourcePath}/abc`, {
    cookie: engineeringCookie,
  });
  await expectStatus(404, `${resourcePath}/2147483647`, {
    cookie: engineeringCookie,
  });
  await expectStatus(403, `${resourcePath}/${outsideResource.id}`, {
    cookie: controllerCookie,
  });
  await expectStatus(403, `${resourcePath}/${engineeringCrew.body.data.id}`, {
    cookie: trdCookie,
  });

  const patchedResource = await expectStatus(
    200,
    `${resourcePath}/${engineeringCrew.body.data.id}`,
    {
      method: "PATCH",
      cookie: adminCookie,
      body: {
        currentStationId: rkmp.id,
        status: "IN_USE",
        skills: [" rail_welding ", "RAIL_WELDING", "TRACK_INSPECTION"],
      },
    },
  );
  check(
    patchedResource.body.data.currentStation.code === "RKMP" &&
      patchedResource.body.data.status === "IN_USE" &&
      patchedResource.body.data.skills.join(",") ===
        "RAIL_WELDING,TRACK_INSPECTION",
    "Admin PATCH updates and normalizes mutable Resource fields",
  );
  await expectStatus(403, `${resourcePath}/${engineeringCrew.body.data.id}`, {
    method: "PATCH",
    cookie: engineeringCookie,
    body: { capacity: 11 },
  });
  await expectStatus(403, `${resourcePath}/${engineeringCrew.body.data.id}`, {
    method: "PATCH",
    cookie: controllerCookie,
    body: { capacity: 11 },
  });
  await expectStatus(400, `${resourcePath}/${engineeringCrew.body.data.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { capacity: 0 },
  });
  await expectStatus(404, `${resourcePath}/${engineeringCrew.body.data.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { currentStationId: 2147483647 },
  });
  await expectStatus(400, `${resourcePath}/${createdTw.body.data.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { department: "ENGINEERING" },
  });
  await expectStatus(400, `${resourcePath}/${engineeringCrew.body.data.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { resourceType: "TOWER_WAGON" },
  });
  await expectStatus(409, `${resourcePath}/${engineeringCrew.body.data.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { resourceId: ` ${prefix.toLowerCase()}st_crew ` },
  });
  await expectStatus(400, `${resourcePath}/${engineeringCrew.body.data.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: {},
  });
  await expectStatus(404, `${resourcePath}/${engineeringCrew.body.data.id}`, {
    method: "DELETE",
    cookie: adminCookie,
  });

  const availabilityResource = engineeringCrew.body.data.id;
  const firstAvailability = await postAvailability(
    adminCookie,
    availabilityResource,
    availabilityBody(),
  );
  check(
    firstAvailability.body.data.durationMin === 120,
    "availability response derives timezone-aware durationMin",
  );
  const persistedAvailability = await prisma.resourceAvailability.findUnique({
    where: { id: firstAvailability.body.data.id },
  });
  check(
    !Object.hasOwn(persistedAvailability, "durationMin"),
    "durationMin is not persisted",
  );
  await postAvailability(
    engineeringCookie,
    availabilityResource,
    availabilityBody({
      availableFrom: "2099-01-02T01:00:00.000Z",
      availableTo: "2099-01-02T02:00:00.000Z",
    }),
    403,
  );
  await postAvailability(
    controllerCookie,
    availabilityResource,
    availabilityBody({
      availableFrom: "2099-01-02T01:00:00.000Z",
      availableTo: "2099-01-02T02:00:00.000Z",
    }),
    403,
  );

  const invalidAvailabilityCases = [
    [{ availableFrom: "not-a-date" }, "malformed availableFrom"],
    [{ availableTo: "2099-01-01" }, "date-only availableTo"],
    [
      { availableFrom: "01:00", availableTo: "05:00" },
      "time-only availability",
    ],
    [
      {
        availableFrom: "2099-01-01T01:00:00.000Z",
        availableTo: "2099-01-01T01:00:00.000Z",
      },
      "equal availability endpoints",
    ],
    [
      {
        availableFrom: "2099-01-01T04:00:00.000Z",
        availableTo: "2099-01-01T03:00:00.000Z",
      },
      "reversed availability endpoints",
    ],
    [{ extra: true }, "unknown availability field"],
  ];
  for (const [overrides, label] of invalidAvailabilityCases) {
    await postAvailability(
      adminCookie,
      availabilityResource,
      availabilityBody(overrides),
      400,
    );
    check(true, `${label} is rejected`);
  }
  await postAvailability(
    adminCookie,
    availabilityResource,
    availabilityBody({
      availableFrom: "2099-01-01T02:00:00.000Z",
      availableTo: "2099-01-01T04:00:00.000Z",
    }),
    409,
  );
  const touchingAvailability = await postAvailability(
    adminCookie,
    availabilityResource,
    availabilityBody({
      availableFrom: "2099-01-01T03:00:00.000Z",
      availableTo: "2099-01-01T05:00:00.000Z",
      note: "Touching interval",
    }),
  );
  check(
    touchingAvailability.body.data.durationMin === 120,
    "availability touching an existing endpoint is allowed",
  );
  const thirdAvailability = await postAvailability(
    adminCookie,
    availabilityResource,
    availabilityBody({
      availableFrom: "2099-01-01T06:00:00.000Z",
      availableTo: "2099-01-01T08:00:00.000Z",
      note: "Third interval",
    }),
  );
  await postAvailability(
    adminCookie,
    2147483647,
    availabilityBody({
      availableFrom: "2099-01-02T01:00:00.000Z",
      availableTo: "2099-01-02T02:00:00.000Z",
    }),
    404,
  );
  await expectStatus(400, `${resourcePath}/abc/availability`, {
    method: "POST",
    cookie: adminCookie,
    body: availabilityBody(),
  });

  const availabilityList = await expectStatus(
    200,
    availabilityPath(availabilityResource),
    { cookie: engineeringCookie },
  );
  check(
    availabilityList.body.data.resourceId === `${prefix}ENG_CREW` &&
      availabilityList.body.data.availability.length === 3,
    "authorized availability GET returns Resource business ID and intervals",
  );
  check(
    availabilityList.body.data.availability.every(
      (interval) => interval.durationMin === 120,
    ),
    "availability GET derives durationMin for every interval",
  );
  await expectStatus(403, availabilityPath(availabilityResource), {
    cookie: trdCookie,
  });
  await expectStatus(403, availabilityPath(outsideResource.id), {
    cookie: controllerCookie,
  });

  const overlapGet = await expectStatus(
    200,
    withQuery(availabilityPath(availabilityResource), {
      from: "2099-01-01T02:00:00.000Z",
      to: "2099-01-01T04:00:00.000Z",
    }),
    { cookie: controllerCookie },
  );
  check(
    overlapGet.body.data.availability
      .map(({ id }) => id)
      .sort((a, b) => a - b)
      .join(",") ===
      [firstAvailability.body.data.id, touchingAvailability.body.data.id]
        .sort((a, b) => a - b)
        .join(","),
    "availability GET uses overlap rather than full-coverage filtering",
  );
  const boundaryGet = await expectStatus(
    200,
    withQuery(availabilityPath(availabilityResource), {
      from: "2099-01-01T05:00:00.000Z",
      to: "2099-01-01T06:00:00.000Z",
    }),
    { cookie: controllerCookie },
  );
  check(
    boundaryGet.body.data.availability.length === 0,
    "availability GET excludes intervals that only touch requested boundaries",
  );
  const fromOnly = await expectStatus(
    200,
    withQuery(availabilityPath(availabilityResource), {
      from: "2099-01-01T05:00:00.000Z",
    }),
    { cookie: controllerCookie },
  );
  check(
    fromOnly.body.data.availability.length === 1 &&
      fromOnly.body.data.availability[0].id === thirdAvailability.body.data.id,
    "availability from-only filter uses availableTo > from",
  );
  const toOnly = await expectStatus(
    200,
    withQuery(availabilityPath(availabilityResource), {
      to: "2099-01-01T01:00:00.001Z",
    }),
    { cookie: controllerCookie },
  );
  check(
    toOnly.body.data.availability.length === 1 &&
      toOnly.body.data.availability[0].id === firstAvailability.body.data.id,
    "availability to-only filter uses availableFrom < to",
  );

  for (const [query, label] of [
    [{ from: "bad" }, "invalid from"],
    [{ to: "05:00" }, "invalid to"],
    [
      {
        from: "2099-01-01T04:00:00.000Z",
        to: "2099-01-01T04:00:00.000Z",
      },
      "equal filter endpoints",
    ],
    [
      {
        from: "2099-01-01T05:00:00.000Z",
        to: "2099-01-01T04:00:00.000Z",
      },
      "reversed filter endpoints",
    ],
    [{ page: 1 }, "unsupported availability filter"],
  ]) {
    await expectStatus(
      400,
      withQuery(availabilityPath(availabilityResource), query),
      { cookie: controllerCookie },
    );
    check(true, `availability GET rejects ${label}`);
  }

  const resourceWithNext = await expectStatus(
    200,
    `${resourcePath}/${availabilityResource}`,
    { cookie: engineeringCookie },
  );
  check(
    resourceWithNext.body.data.nextAvailableAt ===
      "2099-01-01T01:00:00.000Z",
    "Resource GET derives earliest future nextAvailableAt",
  );
  const storedResource = await prisma.resource.findUnique({
    where: { id: availabilityResource },
  });
  check(
    !Object.hasOwn(storedResource, "nextAvailableAt"),
    "nextAvailableAt is not persisted",
  );
  check(
    getNextAvailableAt(
      [
        { availableFrom: new Date("2026-09-04T01:00:00.000Z") },
        { availableFrom: new Date("2026-09-02T01:00:00.000Z") },
      ],
      new Date("2026-09-01T00:00:00.000Z"),
    ).toISOString() === "2026-09-02T01:00:00.000Z",
    "nextAvailableAt helper supports deterministic reference timestamps",
  );

  const patchedAvailability = await expectStatus(
    200,
    `${availabilityPath(availabilityResource)}/${firstAvailability.body.data.id}`,
    {
      method: "PATCH",
      cookie: adminCookie,
      body: {
        availableTo: "2099-01-01T02:30:00.000Z",
        note: "Shortened interval",
      },
    },
  );
  check(
    patchedAvailability.body.data.durationMin === 90 &&
      patchedAvailability.body.data.note === "Shortened interval",
    "Admin PATCH merges availability state and updates derived duration",
  );
  await expectStatus(
    403,
    `${availabilityPath(availabilityResource)}/${firstAvailability.body.data.id}`,
    {
      method: "PATCH",
      cookie: engineeringCookie,
      body: { note: "Forbidden" },
    },
  );
  await expectStatus(
    400,
    `${availabilityPath(availabilityResource)}/${firstAvailability.body.data.id}`,
    {
      method: "PATCH",
      cookie: adminCookie,
      body: { availableFrom: "2099-01-01T02:30:00.000Z" },
    },
  );
  await expectStatus(
    409,
    `${availabilityPath(availabilityResource)}/${firstAvailability.body.data.id}`,
    {
      method: "PATCH",
      cookie: adminCookie,
      body: { availableTo: "2099-01-01T03:30:00.000Z" },
    },
  );
  await expectStatus(
    200,
    `${availabilityPath(availabilityResource)}/${firstAvailability.body.data.id}`,
    {
      method: "PATCH",
      cookie: adminCookie,
      body: { note: "Self excluded from overlap" },
    },
  );
  await expectStatus(
    404,
    `${availabilityPath(createdStCrew.body.data.id)}/${firstAvailability.body.data.id}`,
    {
      method: "PATCH",
      cookie: adminCookie,
      body: { note: "Wrong parent" },
    },
  );
  await expectStatus(
    400,
    `${availabilityPath(availabilityResource)}/abc`,
    {
      method: "PATCH",
      cookie: adminCookie,
      body: { note: "Invalid ID" },
    },
  );
  await expectStatus(
    404,
    `${availabilityPath(availabilityResource)}/2147483647`,
    {
      method: "PATCH",
      cookie: adminCookie,
      body: { note: "Missing ID" },
    },
  );
  await expectStatus(
    404,
    `${availabilityPath(availabilityResource)}/${firstAvailability.body.data.id}`,
    { method: "DELETE", cookie: adminCookie },
  );

  const statusBeforeAvailability = await prisma.resourceAvailability.count({
    where: { resourceId: availabilityResource },
  });
  await expectStatus(200, `${resourcePath}/${availabilityResource}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { status: "OUT_OF_SERVICE" },
  });
  const statusAfterAvailability = await prisma.resourceAvailability.count({
    where: { resourceId: availabilityResource },
  });
  check(
    statusBeforeAvailability === statusAfterAvailability,
    "Resource status changes do not infer or delete availability windows",
  );

  await verifyResourceListValidation(controllerCookie);

  const seededResources = await prisma.resource.findMany({
    where: {
      resourceId: {
        in: [
          "ENG_CREW_01",
          "ENG_CREW_02",
          "TM_01",
          "BCM_01",
          "ST_CREW_01",
          "ST_CREW_02",
          "TRD_CREW_01",
          "TRD_CREW_02",
          "TW_01",
          "TW_02",
          "SHARED_CREW_01",
          "ENG_CREW_INACTIVE",
        ],
      },
    },
    include: { availability: true },
  });
  check(seededResources.length === 12, "seed contains exactly 12 Stage 8 resources");
  check(
    seededResources.every(({ source }) => source === "SYNTHETIC"),
    "all Stage 8 seed resources are marked SYNTHETIC",
  );
  const seededAvailability = seededResources.flatMap(
    ({ availability }) => availability,
  );
  check(
    seededAvailability.length === 17,
    "seed contains exactly 17 deterministic availability intervals",
  );
  check(
    seededAvailability.every(
      ({ availableFrom, availableTo }) =>
        availableFrom >= new Date("2026-09-01T00:00:00.000Z") &&
        availableTo < new Date("2026-09-08T00:00:00.000Z"),
    ),
    "seed availability stays within the fixed September 1-7 horizon",
  );
  check(
    seededResources.every((resource) =>
      resource.availability.every(
        (left, leftIndex, intervals) =>
          intervals.every(
            (right, rightIndex) =>
              leftIndex === rightIndex ||
              left.availableFrom >= right.availableTo ||
              left.availableTo <= right.availableFrom,
          ),
      ),
    ),
    "seed availability intervals do not overlap per Resource",
  );
  const seededTw = seededResources.find(({ resourceId }) => resourceId === "TW_01");
  const seededTm = seededResources.find(({ resourceId }) => resourceId === "TM_01");
  check(
    seededTw.resourceType === "TOWER_WAGON" &&
      seededTw.department === "TRD" &&
      seededTm.resourceType === "TAMPING_MACHINE" &&
      seededTm.department === "ENGINEERING",
    "representative seed machines obey department consistency",
  );

  await expectStatus(200, "/", { cookie: controllerCookie });
  await expectStatus(200, "/api/v1/health");
  await expectStatus(200, "/api/v1/stations", { cookie: controllerCookie });
  await expectStatus(200, "/api/v1/sections", { cookie: controllerCookie });
  await expectStatus(200, "/api/v1/assets", { cookie: controllerCookie });
  await expectStatus(200, "/api/v1/maintenance/tasks", {
    cookie: controllerCookie,
  });
  await expectStatus(200, "/api/v1/maintenance/tasks/inbox/summary", {
    cookie: controllerCookie,
  });
  await expectStatus(200, "/api/v1/train-movements", {
    cookie: controllerCookie,
  });
  await expectStatus(200, "/api/v1/freight-forecasts", {
    cookie: controllerCookie,
  });
  await expectStatus(200, "/api/v1/auth/me", { cookie: controllerCookie });
  await expectStatus(404, "/api/v1/does-not-exist");

  check(
    outsideAvailability.resourceId === outsideResource.id,
    "outside-scope fixture remains associated with its Resource",
  );
  console.log(`Stage 8 verification passed: ${checksPassed}/${checksPassed} checks`);
};

try {
  await main();
} finally {
  const testResources = await prisma.resource.findMany({
    where: { resourceId: { startsWith: prefix } },
    select: { id: true },
  });
  const testResourceIds = testResources.map(({ id }) => id);
  if (testResourceIds.length) {
    await prisma.resourceAvailability.deleteMany({
      where: { resourceId: { in: testResourceIds } },
    });
    await prisma.resource.deleteMany({ where: { id: { in: testResourceIds } } });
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
