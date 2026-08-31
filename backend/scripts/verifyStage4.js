import app from "../src/app.js";
import prisma from "../src/config/prisma.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
const jwtSecret = process.env.JWT_SECRET;

if (!demoPassword || !jwtSecret) {
  throw new Error(
    "DEMO_USER_PASSWORD and JWT_SECRET are required for Stage 4 verification",
  );
}

const suffix = `${Date.now()}`;
const testPrefix = `S4TEST_${suffix}_`;
const temporaryStationIds = [];
const temporarySectionIds = [];
let server;
let baseUrl;
let checksPassed = 0;

const assert = (condition, message) => {
  if (!condition) {
    throw new Error(message);
  }
};

const check = (condition, message) => {
  assert(condition, message);
  checksPassed += 1;
  console.log(`PASS ${checksPassed}: ${message}`);
};

const containsSensitiveField = (value) => {
  if (!value || typeof value !== "object") {
    return false;
  }

  if (Object.hasOwn(value, "password") || Object.hasOwn(value, "passwordHash")) {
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
      ...(body && { "content-type": "application/json" }),
      ...(cookie && { cookie }),
      ...headers,
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  const data = await response.json();

  assert(
    !containsSensitiveField(data),
    `${method} ${path} exposed a password field`,
  );

  return {
    status: response.status,
    body: data,
    headers: response.headers,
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

  return { ...response, cookie: cookiePair(response.setCookie) };
};

const expectStatus = async (status, path, options) => {
  const response = await request(path, options);
  check(
    response.status === status,
    `${options?.method || "GET"} ${path} returns ${status}`,
  );
  return response;
};

const postAsset = (cookie, body, status = 201) =>
  expectStatus(status, "/api/v1/assets", {
    method: "POST",
    cookie,
    body,
  });

const assetBody = (overrides = {}) => ({
  assetId: `${testPrefix}DEFAULT`,
  name: "Stage 4 Temporary Asset",
  department: "ENGINEERING",
  assetType: "TRACK",
  sectionId: overrides.sectionId,
  kmFrom: 1,
  kmTo: 2,
  condition: "GOOD",
  inspectionScore: 90,
  sourceSystem: "TMS",
  isActive: true,
  ...overrides,
});

const main = async () => {
  server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const root = await expectStatus(200, "/", {
    headers: { origin: process.env.FRONTEND_URL || "http://localhost:5173" },
  });
  check(root.body.success === true, "Stage 1 public root remains successful");
  await expectStatus(200, "/api/v1/health");

  const adminLogin = await login("admin@example.com");
  const controllerLogin = await login("controller@example.com");
  const engineeringLogin = await login("engineering.user@example.com");
  const stLogin = await login("st.user@example.com");
  const trdLogin = await login("trd.user@example.com");
  check(adminLogin.status === 200, "Stage 3 Admin login succeeds");
  check(controllerLogin.status === 200, "Stage 3 Controller login succeeds");
  check(engineeringLogin.status === 200, "Stage 3 Engineering login succeeds");
  check(stLogin.status === 200, "Stage 3 S&T login succeeds");
  check(trdLogin.status === 200, "Stage 3 TRD login succeeds");
  await expectStatus(200, "/api/v1/auth/me", { cookie: adminLogin.cookie });
  const logout = await expectStatus(200, "/api/v1/auth/logout", {
    method: "POST",
    cookie: stLogin.cookie,
  });
  check(Boolean(logout.setCookie), "Stage 3 logout clears the auth cookie");
  await expectStatus(401, "/api/v1/auth/me");

  await expectStatus(401, "/api/v1/assets");
  await expectStatus(401, "/api/v1/assets", {
    method: "POST",
    body: {},
  });

  const bpl = await prisma.station.findUnique({ where: { code: "BPL" } });
  const rkmp = await prisma.station.findUnique({ where: { code: "RKMP" } });
  const vid = await prisma.station.findUnique({ where: { code: "VID" } });
  const shortSection = await prisma.section.findUnique({
    where: {
      fromStationId_toStationId: {
        fromStationId: bpl.id,
        toStationId: rkmp.id,
      },
    },
  });
  const longSection = await prisma.section.findUnique({
    where: {
      fromStationId_toStationId: {
        fromStationId: bpl.id,
        toStationId: vid.id,
      },
    },
  });
  check(
    shortSection.distanceKm === 7 && longSection.distanceKm === 56,
    "Stage 2 distanceKm values are used for Asset KM validation",
  );

  const delhiOne = await prisma.station.create({
    data: {
      code: `S4D${suffix}A`,
      name: `${testPrefix}Delhi Station A`,
      division: "Delhi",
      zone: "NR",
    },
  });
  temporaryStationIds.push(delhiOne.id);
  const delhiTwo = await prisma.station.create({
    data: {
      code: `S4D${suffix}B`,
      name: `${testPrefix}Delhi Station B`,
      division: "Delhi",
      zone: "NR",
    },
  });
  temporaryStationIds.push(delhiTwo.id);
  const delhiSection = await prisma.section.create({
    data: {
      name: `${testPrefix}Delhi Section`,
      fromStationId: delhiOne.id,
      toStationId: delhiTwo.id,
      distanceKm: 25,
    },
  });
  temporarySectionIds.push(delhiSection.id);

  const seededAssetIds = [
    "ENG_TRACK_001",
    "ENG_TURNOUT_002",
    "ST_SIGNAL_014",
    "ST_POINT_MACHINE_015",
    "TRD_OHE_021",
    "TRD_INSULATOR_022",
    "ENG_BRIDGE_003",
    "TRD_OHE_023",
  ];
  const seededAssetCount = await prisma.asset.count({
    where: { assetId: { in: seededAssetIds } },
  });
  check(seededAssetCount === 8, "all eight idempotent demo Assets exist once");

  const engineeringAsset = await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `  ${testPrefix.toLowerCase()}eng_001  `,
      sectionId: shortSection.id,
      kmFrom: 0,
      kmTo: 0,
      inspectionScore: 0,
      isActive: false,
    }),
  );
  check(
    engineeringAsset.body.data.assetId === `${testPrefix}ENG_001`,
    "POST normalizes canonical assetId with trim and uppercase",
  );
  check(
    engineeringAsset.body.data.kmFrom === 0 &&
      engineeringAsset.body.data.inspectionScore === 0 &&
      engineeringAsset.body.data.isActive === false,
    "POST preserves valid zero values and isActive false",
  );

  const signalAsset = await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}ST_001`,
      department: "ST",
      assetType: "SIGNAL",
      sectionId: shortSection.id,
      sourceSystem: "SMMS",
    }),
  );
  const trdAsset = await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}TRD_001`,
      department: "TRD",
      assetType: "OHE",
      sectionId: shortSection.id,
      condition: "POOR",
      sourceSystem: "TDMS",
      commissionedAt: "2020-01-01T00:00:00.000Z",
      lastInspectionAt: "2026-08-01T00:00:00.000Z",
      lastMaintenanceAt: null,
    }),
  );
  check(signalAsset.body.data.department === "ST", "valid S&T Asset is created");
  check(trdAsset.body.data.department === "TRD", "valid TRD Asset is created");
  const manualAsset = await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}MANUAL_TRD`,
      department: "TRD",
      assetType: "OHE",
      sectionId: shortSection.id,
      sourceSystem: "MANUAL",
    }),
  );
  const syntheticAsset = await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}SYNTHETIC_ST`,
      department: "ST",
      assetType: "SIGNAL",
      sectionId: shortSection.id,
      sourceSystem: "SYNTHETIC",
    }),
  );
  check(
    manualAsset.body.data.department === "TRD" &&
      syntheticAsset.body.data.department === "ST",
    "MANUAL and SYNTHETIC sources support any department",
  );

  const delhiAsset = await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}DELHI_TRD`,
      department: "TRD",
      assetType: "OHE",
      sectionId: delhiSection.id,
      sourceSystem: "TDMS",
    }),
  );
  const patchTarget = await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}PATCH_TARGET`,
      department: "ENGINEERING",
      assetType: "TRACK",
      sectionId: longSection.id,
      kmFrom: 15,
      kmTo: 17,
      sourceSystem: "TMS",
    }),
  );

  await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: engineeringAsset.body.data.assetId,
      sectionId: shortSection.id,
    }),
    409,
  );

  for (const missingField of [
    "assetId",
    "department",
    "assetType",
    "sectionId",
    "sourceSystem",
  ]) {
    const body = assetBody({
      assetId: `${testPrefix}MISSING_${missingField}`,
      sectionId: shortSection.id,
    });
    delete body[missingField];
    await postAsset(adminLogin.cookie, body, 400);
  }

  await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}NO_SECTION`,
      sectionId: 2147483647,
    }),
    404,
  );
  await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}BAD_DEPARTMENT`,
      department: "INVALID",
      sectionId: shortSection.id,
    }),
    400,
  );
  await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}NEGATIVE_KM`,
      sectionId: shortSection.id,
      kmFrom: -1,
    }),
    400,
  );
  await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}NEGATIVE_KM_TO`,
      sectionId: shortSection.id,
      kmTo: -1,
    }),
    400,
  );
  await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}REVERSED_KM`,
      sectionId: shortSection.id,
      kmFrom: 3,
      kmTo: 2,
    }),
    400,
  );
  await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}OUTSIDE_KM`,
      sectionId: shortSection.id,
      kmFrom: 7.1,
      kmTo: 7.1,
    }),
    400,
  );
  for (const inspectionScore of [-1, 101]) {
    await postAsset(
      adminLogin.cookie,
      assetBody({
        assetId: `${testPrefix}BAD_SCORE_${inspectionScore}`,
        sectionId: shortSection.id,
        inspectionScore,
      }),
      400,
    );
  }
  await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}SOURCE_MISMATCH`,
      department: "TRD",
      sourceSystem: "TMS",
      sectionId: shortSection.id,
    }),
    400,
  );
  await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}BAD_CONDITION`,
      condition: "INVALID",
      sectionId: shortSection.id,
    }),
    400,
  );
  await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}BAD_SOURCE`,
      sourceSystem: "INVALID",
      sectionId: shortSection.id,
    }),
    400,
  );
  await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}BAD_DATE`,
      commissionedAt: "not-a-date",
      sectionId: shortSection.id,
    }),
    400,
  );
  await postAsset(
    adminLogin.cookie,
    assetBody({
      assetId: `${testPrefix}BAD_BOOLEAN`,
      isActive: "false",
      sectionId: shortSection.id,
    }),
    400,
  );

  const adminAssets = await expectStatus(200, "/api/v1/assets", {
    cookie: adminLogin.cookie,
  });
  check(
    adminAssets.body.data.some(({ id }) => id === delhiAsset.body.data.id),
    "Admin reads Assets without automatic department/division restriction",
  );

  const trdAssets = await expectStatus(200, "/api/v1/assets", {
    cookie: trdLogin.cookie,
  });
  check(
    trdAssets.body.data.length > 0 &&
      trdAssets.body.data.every(
        (asset) =>
          asset.department === "TRD" &&
          asset.section.fromStation.division === "Bhopal" &&
          asset.section.toStation.division === "Bhopal",
      ) &&
      !trdAssets.body.data.some(({ id }) => id === delhiAsset.body.data.id),
    "TRD user sees only TRD Assets in the authorized division",
  );
  const engineeringAssets = await expectStatus(200, "/api/v1/assets", {
    cookie: engineeringLogin.cookie,
  });
  check(
    engineeringAssets.body.data.length > 0 &&
      engineeringAssets.body.data.every(
        (asset) =>
          asset.department === "ENGINEERING" &&
          asset.section.fromStation.division === "Bhopal" &&
          asset.section.toStation.division === "Bhopal",
      ),
    "Engineering user sees only Engineering Assets in the authorized division",
  );
  const controllerAssets = await expectStatus(200, "/api/v1/assets", {
    cookie: controllerLogin.cookie,
  });
  check(
    new Set(controllerAssets.body.data.map(({ department }) => department)).size ===
      3 &&
      controllerAssets.body.data.every(
        (asset) =>
          asset.section.fromStation.division === "Bhopal" &&
          asset.section.toStation.division === "Bhopal",
      ) &&
      !controllerAssets.body.data.some(({ id }) => id === delhiAsset.body.data.id),
    "Controller sees all departments only in the authorized division",
  );

  await expectStatus(403, "/api/v1/assets?department=ENGINEERING", {
    cookie: trdLogin.cookie,
  });
  await expectStatus(403, `/api/v1/assets?sectionId=${delhiSection.id}`, {
    cookie: trdLogin.cookie,
  });
  await expectStatus(403, `/api/v1/assets?sectionId=${delhiSection.id}`, {
    cookie: controllerLogin.cookie,
  });

  const sectionFilter = await expectStatus(
    200,
    `/api/v1/assets?sectionId=${shortSection.id}`,
    { cookie: trdLogin.cookie },
  );
  check(
    sectionFilter.body.data.every(
      (asset) => asset.sectionId === shortSection.id,
    ),
    "authorized sectionId filter works within backend scope",
  );
  const typeFilter = await expectStatus(200, "/api/v1/assets?assetType=ohe", {
    cookie: adminLogin.cookie,
  });
  check(
    typeFilter.body.data.length > 0 &&
      typeFilter.body.data.every(
        ({ assetType }) => assetType.toLowerCase() === "ohe",
      ),
    "assetType filter is case-insensitive",
  );
  const conditionFilter = await expectStatus(
    200,
    "/api/v1/assets?condition=POOR",
    { cookie: adminLogin.cookie },
  );
  check(
    conditionFilter.body.data.length > 0 &&
      conditionFilter.body.data.every(({ condition }) => condition === "POOR"),
    "condition filter works",
  );
  const searchFilter = await expectStatus(200, "/api/v1/assets?search=insulator", {
    cookie: adminLogin.cookie,
  });
  check(searchFilter.body.data.length > 0, "case-insensitive Asset search works");
  const sourceFilter = await expectStatus(
    200,
    "/api/v1/assets?sourceSystem=TDMS",
    { cookie: adminLogin.cookie },
  );
  check(
    sourceFilter.body.data.length > 0 &&
      sourceFilter.body.data.every(({ sourceSystem }) => sourceSystem === "TDMS"),
    "sourceSystem filter works",
  );
  const activeFilter = await expectStatus(200, "/api/v1/assets?isActive=false", {
    cookie: adminLogin.cookie,
  });
  check(
    activeFilter.body.data.length > 0 &&
      activeFilter.body.data.every(({ isActive }) => isActive === false),
    "isActive=false filter is parsed as boolean false",
  );
  const combinedFilter = await expectStatus(
    200,
    `/api/v1/assets?department=ENGINEERING&sectionId=${shortSection.id}&condition=GOOD&isActive=false`,
    { cookie: adminLogin.cookie },
  );
  check(
    combinedFilter.body.data.some(
      ({ id }) => id === engineeringAsset.body.data.id,
    ),
    "combined Asset filters work together",
  );

  for (const query of [
    "department=INVALID",
    "condition=INVALID",
    "sourceSystem=INVALID",
    "sectionId=12abc",
    "isActive=not-boolean",
  ]) {
    await expectStatus(400, `/api/v1/assets?${query}`, {
      cookie: adminLogin.cookie,
    });
  }

  const authorizedById = await expectStatus(
    200,
    `/api/v1/assets/${trdAsset.body.data.id}`,
    { cookie: trdLogin.cookie },
  );
  check(
    authorizedById.body.data.section?.fromStation &&
      authorizedById.body.data.section?.toStation,
    "GET Asset by ID includes Section and both endpoint Stations",
  );
  await expectStatus(400, "/api/v1/assets/abc", { cookie: adminLogin.cookie });
  await expectStatus(400, "/api/v1/assets/12abc", {
    cookie: adminLogin.cookie,
  });
  await expectStatus(404, "/api/v1/assets/2147483647", {
    cookie: adminLogin.cookie,
  });
  await expectStatus(403, `/api/v1/assets/${engineeringAsset.body.data.id}`, {
    cookie: trdLogin.cookie,
  });
  await expectStatus(403, `/api/v1/assets/${delhiAsset.body.data.id}`, {
    cookie: trdLogin.cookie,
  });
  await expectStatus(403, `/api/v1/assets/${delhiAsset.body.data.id}`, {
    cookie: controllerLogin.cookie,
  });

  await expectStatus(403, `/api/v1/assets/${patchTarget.body.data.id}`, {
    method: "PATCH",
    cookie: controllerLogin.cookie,
    body: { name: "Denied" },
  });
  await expectStatus(403, `/api/v1/assets/${patchTarget.body.data.id}`, {
    method: "PATCH",
    cookie: trdLogin.cookie,
    body: { name: "Denied", department: "TRD" },
  });
  await postAsset(
    controllerLogin.cookie,
    assetBody({
      assetId: `${testPrefix}CONTROLLER_DENIED`,
      sectionId: shortSection.id,
    }),
    403,
  );
  await postAsset(
    trdLogin.cookie,
    assetBody({
      assetId: `${testPrefix}DEPARTMENT_DENIED`,
      department: "TRD",
      sectionId: shortSection.id,
      sourceSystem: "TDMS",
    }),
    403,
  );
  await expectStatus(400, "/api/v1/assets/12abc", {
    method: "PATCH",
    cookie: adminLogin.cookie,
    body: { name: "Invalid route ID" },
  });
  await expectStatus(400, `/api/v1/assets/${patchTarget.body.data.id}`, {
    method: "PATCH",
    cookie: adminLogin.cookie,
    body: {},
  });

  const partialPatch = await expectStatus(
    200,
    `/api/v1/assets/${patchTarget.body.data.id}`,
    {
      method: "PATCH",
      cookie: adminLogin.cookie,
      body: { name: "Stage 4 Patched Name" },
    },
  );
  check(
    partialPatch.body.data.name === "Stage 4 Patched Name" &&
      partialPatch.body.data.kmFrom === 15 &&
      partialPatch.body.data.kmTo === 17 &&
      partialPatch.body.data.department === "ENGINEERING" &&
      partialPatch.body.data.sourceSystem === "TMS",
    "partial PATCH leaves unspecified fields unchanged",
  );
  await expectStatus(409, `/api/v1/assets/${patchTarget.body.data.id}`, {
    method: "PATCH",
    cookie: adminLogin.cookie,
    body: { assetId: engineeringAsset.body.data.assetId },
  });
  await expectStatus(400, `/api/v1/assets/${patchTarget.body.data.id}`, {
    method: "PATCH",
    cookie: adminLogin.cookie,
    body: { inspectionScore: 101 },
  });
  await expectStatus(400, `/api/v1/assets/${patchTarget.body.data.id}`, {
    method: "PATCH",
    cookie: adminLogin.cookie,
    body: { kmFrom: -1 },
  });
  await expectStatus(404, `/api/v1/assets/${patchTarget.body.data.id}`, {
    method: "PATCH",
    cookie: adminLogin.cookie,
    body: { sectionId: 2147483647 },
  });
  await expectStatus(400, `/api/v1/assets/${patchTarget.body.data.id}`, {
    method: "PATCH",
    cookie: adminLogin.cookie,
    body: { sectionId: shortSection.id },
  });
  await expectStatus(400, `/api/v1/assets/${patchTarget.body.data.id}`, {
    method: "PATCH",
    cookie: adminLogin.cookie,
    body: { department: "TRD" },
  });

  const departmentAndSourcePatch = await expectStatus(
    200,
    `/api/v1/assets/${patchTarget.body.data.id}`,
    {
      method: "PATCH",
      cookie: adminLogin.cookie,
      body: { department: "TRD", sourceSystem: "TDMS" },
    },
  );
  check(
    departmentAndSourcePatch.body.data.department === "TRD" &&
      departmentAndSourcePatch.body.data.sourceSystem === "TDMS",
    "PATCH validates department and sourceSystem against final merged state",
  );
  const normalizedPatch = await expectStatus(
    200,
    `/api/v1/assets/${patchTarget.body.data.id}`,
    {
      method: "PATCH",
      cookie: adminLogin.cookie,
      body: { assetId: `  ${testPrefix.toLowerCase()}patched  ` },
    },
  );
  check(
    normalizedPatch.body.data.assetId === `${testPrefix}PATCHED`,
    "PATCH normalizes a changed canonical assetId",
  );
  const inactivePatch = await expectStatus(
    200,
    `/api/v1/assets/${patchTarget.body.data.id}`,
    {
      method: "PATCH",
      cookie: adminLogin.cookie,
      body: { isActive: false },
    },
  );
  check(inactivePatch.body.data.isActive === false, "PATCH preserves isActive false");
  const sectionAndKmPatch = await expectStatus(
    200,
    `/api/v1/assets/${patchTarget.body.data.id}`,
    {
      method: "PATCH",
      cookie: adminLogin.cookie,
      body: { sectionId: shortSection.id, kmFrom: 1, kmTo: 2 },
    },
  );
  check(
    sectionAndKmPatch.body.data.sectionId === shortSection.id &&
      sectionAndKmPatch.body.data.kmFrom === 1 &&
      sectionAndKmPatch.body.data.kmTo === 2,
    "PATCH accepts Section and KM changes that are valid together",
  );
  await expectStatus(404, `/api/v1/assets/${patchTarget.body.data.id}`, {
    method: "DELETE",
    cookie: adminLogin.cookie,
  });

  const stations = await expectStatus(200, "/api/v1/stations?code=BPL", {
    cookie: adminLogin.cookie,
  });
  check(stations.body.data[0]?.id === bpl.id, "Stage 2 Station list still works");
  await expectStatus(200, `/api/v1/stations/${bpl.id}`, {
    cookie: adminLogin.cookie,
  });
  const sections = await expectStatus(200, "/api/v1/sections", {
    cookie: adminLogin.cookie,
  });
  check(
    sections.body.data.some(({ id }) => id === shortSection.id),
    "Stage 2 Section list and relationships still work",
  );
  await expectStatus(200, `/api/v1/sections/${shortSection.id}`, {
    cookie: adminLogin.cookie,
  });

  console.log(`Stage 4 verification completed: ${checksPassed} checks passed.`);
};

try {
  await main();
} finally {
  await prisma.asset.deleteMany({
    where: { assetId: { startsWith: testPrefix } },
  });

  if (temporarySectionIds.length) {
    await prisma.section.deleteMany({
      where: { id: { in: temporarySectionIds } },
    });
  }

  if (temporaryStationIds.length) {
    await prisma.station.deleteMany({
      where: { id: { in: temporaryStationIds } },
    });
  }

  if (server) {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }

  await prisma.$disconnect();
}
