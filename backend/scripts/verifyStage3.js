import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";
import { AUTH_COOKIE_NAME } from "../src/config/auth.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
const jwtSecret = process.env.JWT_SECRET;

if (!demoPassword || !jwtSecret) {
  throw new Error(
    "DEMO_USER_PASSWORD and JWT_SECRET are required for Stage 3 verification",
  );
}

let checksPassed = 0;
const temporaryStationIds = [];
const temporarySectionIds = [];
let server;
let baseUrl;
let originalStActive;
let originalTrdScope;
let originalControllerScope;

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

const hasSensitiveUserField = (value) => {
  if (!value || typeof value !== "object") {
    return false;
  }

  if (Object.hasOwn(value, "password") || Object.hasOwn(value, "passwordHash")) {
    return true;
  }

  return Object.values(value).some(hasSensitiveUserField);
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
    !hasSensitiveUserField(data),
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

const login = async (email, password = demoPassword) => {
  const response = await request("/api/v1/auth/login", {
    method: "POST",
    body: { email, password },
  });

  return {
    ...response,
    cookie: cookiePair(response.setCookie),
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

const main = async () => {
  server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;

  const root = await expectStatus(200, "/", {
    headers: { origin: process.env.FRONTEND_URL || "http://localhost:5173" },
  });
  check(root.body.success === true, "public root response remains successful");
  check(
    root.headers.get("access-control-allow-origin") ===
      (process.env.FRONTEND_URL || "http://localhost:5173"),
    "CORS returns only the configured frontend origin",
  );
  check(
    root.headers.get("access-control-allow-credentials") === "true",
    "CORS allows credentialed frontend requests",
  );
  await expectStatus(200, "/api/v1/health");

  await expectStatus(401, "/api/v1/auth/me");
  await expectStatus(401, "/api/v1/stations");
  await expectStatus(401, "/api/v1/sections");
  await expectStatus(400, "/api/v1/auth/login", {
    method: "POST",
    body: { password: demoPassword },
  });
  await expectStatus(400, "/api/v1/auth/login", {
    method: "POST",
    body: { email: "trd.user@example.com" },
  });
  const unknownLogin = await expectStatus(401, "/api/v1/auth/login", {
    method: "POST",
    body: { email: "unknown@example.com", password: demoPassword },
  });
  const wrongPassword = await expectStatus(401, "/api/v1/auth/login", {
    method: "POST",
    body: { email: "trd.user@example.com", password: "incorrect-password" },
  });
  check(
    unknownLogin.body.message === wrongPassword.body.message,
    "unknown-user and wrong-password failures use the same message",
  );

  const trdLogin = await login("  TRD.USER@EXAMPLE.COM  ");
  check(trdLogin.status === 200, "valid normalized-email login succeeds");
  check(Boolean(trdLogin.cookie), "login sets an authentication cookie");
  check(/HttpOnly/i.test(trdLogin.setCookie), "authentication cookie is HTTP-only");
  check(/SameSite=Lax/i.test(trdLogin.setCookie), "authentication cookie uses SameSite=Lax");
  check(/Path=\//i.test(trdLogin.setCookie), "authentication cookie uses the root path");
  check(!/;\s*Secure/i.test(trdLogin.setCookie), "development cookie works without HTTPS");
  check(
    !Object.hasOwn(trdLogin.body.data, "token"),
    "login does not return the JWT in the response body",
  );
  const jwtValue = trdLogin.cookie.slice(`${AUTH_COOKIE_NAME}=`.length);
  const jwtPayload = jwt.decode(jwtValue);
  check(
    Object.keys(jwtPayload).every((key) => ["sub", "iat", "exp"].includes(key)),
    "JWT contains identity and timing claims only",
  );
  const expiresMatch = trdLogin.setCookie.match(/Expires=([^;]+)/i);
  check(
    !expiresMatch || new Date(expiresMatch[1]).getTime() <= jwtPayload.exp * 1000,
    "cookie expiry does not outlive JWT expiry",
  );

  await expectStatus(200, "/api/v1/auth/me", { cookie: trdLogin.cookie });
  const invalidToken = jwt.sign({}, "invalid-stage3-secret", {
    subject: jwtPayload.sub,
    expiresIn: "8h",
  });
  await expectStatus(401, "/api/v1/auth/me", {
    cookie: `${AUTH_COOKIE_NAME}=${invalidToken}`,
  });
  await expectStatus(401, "/api/v1/auth/me", {
    cookie: `${AUTH_COOKIE_NAME}=not-a-jwt`,
  });
  const expiredToken = jwt.sign({}, jwtSecret, {
    subject: jwtPayload.sub,
    expiresIn: -1,
  });
  await expectStatus(401, "/api/v1/auth/me", {
    cookie: `${AUTH_COOKIE_NAME}=${expiredToken}`,
  });

  const users = await prisma.user.findMany();
  check(users.length >= 5, "all five logical demo users exist");
  check(
    users.every(
      (user) =>
        user.passwordHash !== demoPassword &&
        bcrypt.getRounds(user.passwordHash) >= 10,
    ),
    "database stores bcrypt hashes rather than the demo password",
  );
  check(
    users.some(
      (user) =>
        user.role === "CONTROLLER" &&
        user.department === null &&
        user.division === "Bhopal" &&
        user.zone === "WCR",
    ),
    "controller demo scope is configured correctly",
  );
  check(
    ["ENGINEERING", "ST", "TRD"].every((department) =>
      users.some(
        (user) =>
          user.role === "DEPARTMENT_USER" &&
          user.department === department &&
          user.division === "Bhopal" &&
          user.zone === "WCR",
      ),
    ),
    "all department-user demo scopes are configured correctly",
  );

  const stUser = users.find((user) => user.email === "st.user@example.com");
  originalStActive = stUser.isActive;
  const stLogin = await login(stUser.email);
  check(stLogin.status === 200, "active-account login succeeds before deactivation");
  await prisma.user.update({ where: { id: stUser.id }, data: { isActive: false } });
  await expectStatus(401, "/api/v1/auth/login", {
    method: "POST",
    body: { email: stUser.email, password: demoPassword },
  });
  await expectStatus(401, "/api/v1/auth/me", { cookie: stLogin.cookie });
  await prisma.user.update({
    where: { id: stUser.id },
    data: { isActive: originalStActive },
  });

  const logout = await expectStatus(200, "/api/v1/auth/logout", {
    method: "POST",
    cookie: trdLogin.cookie,
  });
  check(
    logout.setCookie.startsWith(`${AUTH_COOKIE_NAME}=`) &&
      /Expires=Thu, 01 Jan 1970/i.test(logout.setCookie) &&
      /HttpOnly/i.test(logout.setCookie) &&
      /SameSite=Lax/i.test(logout.setCookie) &&
      /Path=\//i.test(logout.setCookie),
    "logout clears the same cookie with compatible attributes",
  );
  await expectStatus(401, "/api/v1/auth/me");

  const adminLogin = await login("admin@example.com");
  const controllerLogin = await login("controller@example.com");
  const engineeringLogin = await login("engineering.user@example.com");
  check(adminLogin.status === 200, "Admin login succeeds");
  check(controllerLogin.status === 200, "Controller login succeeds");
  check(engineeringLogin.status === 200, "Engineering user login succeeds");

  const trdStations = await expectStatus(200, "/api/v1/stations?division=Bhopal", {
    cookie: trdLogin.cookie,
  });
  const engineeringStations = await expectStatus(
    200,
    "/api/v1/stations?division=Bhopal",
    { cookie: engineeringLogin.cookie },
  );
  check(
    trdStations.body.data.length > 0 &&
      JSON.stringify(trdStations.body.data.map(({ id }) => id).sort()) ===
        JSON.stringify(engineeringStations.body.data.map(({ id }) => id).sort()),
    "TRD and Engineering users share the same Bhopal Station master data",
  );
  const trdSections = await expectStatus(200, "/api/v1/sections?division=Bhopal", {
    cookie: trdLogin.cookie,
  });
  check(trdSections.body.data.length > 0, "TRD user can read Bhopal Sections");
  check(
    trdSections.body.data.every(
      (section) =>
        section.fromStation.division === "Bhopal" &&
        section.toStation.division === "Bhopal",
    ),
    "scoped Section includes contain only authorized endpoint Stations",
  );
  await expectStatus(200, "/api/v1/stations?division=Bhopal", {
    cookie: controllerLogin.cookie,
  });
  await expectStatus(200, "/api/v1/sections?division=Bhopal", {
    cookie: controllerLogin.cookie,
  });

  const suffix = `${Date.now()}`.slice(-7);
  const stationOne = await expectStatus(201, "/api/v1/stations", {
    method: "POST",
    cookie: adminLogin.cookie,
    body: {
      code: `S3A${suffix}`,
      name: "Stage 3 Temporary Delhi One",
      division: "Delhi",
      zone: "NR",
    },
  });
  temporaryStationIds.push(stationOne.body.data.id);
  const stationTwo = await expectStatus(201, "/api/v1/stations", {
    method: "POST",
    cookie: adminLogin.cookie,
    body: {
      code: `S3B${suffix}`,
      name: "Stage 3 Temporary Delhi Two",
      division: "Delhi",
      zone: "NR",
    },
  });
  temporaryStationIds.push(stationTwo.body.data.id);
  await expectStatus(200, `/api/v1/stations/${stationOne.body.data.id}`, {
    cookie: adminLogin.cookie,
  });
  await expectStatus(200, `/api/v1/stations/${stationOne.body.data.id}`, {
    method: "PATCH",
    cookie: adminLogin.cookie,
    body: { name: "Stage 3 Temporary Delhi One Updated" },
  });
  const section = await expectStatus(201, "/api/v1/sections", {
    method: "POST",
    cookie: adminLogin.cookie,
    body: {
      name: "Stage 3 Temporary Delhi Section",
      fromStationId: stationOne.body.data.id,
      toStationId: stationTwo.body.data.id,
      distanceKm: 10,
    },
  });
  temporarySectionIds.push(section.body.data.id);
  await expectStatus(200, `/api/v1/sections/${section.body.data.id}`, {
    method: "PATCH",
    cookie: adminLogin.cookie,
    body: { distanceKm: 11 },
  });
  const adminStations = await expectStatus(200, "/api/v1/stations", {
    cookie: adminLogin.cookie,
  });
  check(
    adminStations.body.data.some(({ id }) => id === stationOne.body.data.id),
    "Admin can read unrestricted Station master data",
  );
  const adminSections = await expectStatus(200, "/api/v1/sections", {
    cookie: adminLogin.cookie,
  });
  check(
    adminSections.body.data.some(({ id }) => id === section.body.data.id),
    "Admin can read unrestricted Section master data",
  );

  for (const [roleName, cookie] of [
    ["Department User", trdLogin.cookie],
    ["Controller", controllerLogin.cookie],
  ]) {
    const crossDivisionStations = await expectStatus(
      200,
      "/api/v1/stations?division=Delhi&role=ADMIN&department=ENGINEERING&zone=NR",
      { cookie },
    );
    check(
      crossDivisionStations.body.data.length === 0,
      `${roleName} cannot broaden Station scope with query fields`,
    );
    const crossDivisionSections = await expectStatus(
      200,
      "/api/v1/sections?division=Delhi",
      { cookie },
    );
    check(
      crossDivisionSections.body.data.length === 0,
      `${roleName} cannot broaden Section scope with a division filter`,
    );
    await expectStatus(404, `/api/v1/stations/${stationOne.body.data.id}`, {
      cookie,
    });
    await expectStatus(404, `/api/v1/sections/${section.body.data.id}`, {
      cookie,
    });
    await expectStatus(403, "/api/v1/stations", {
      method: "POST",
      cookie,
      body: {
        code: `DENIED${suffix}`,
        name: "Denied",
        division: "Delhi",
        zone: "NR",
        role: "ADMIN",
      },
    });
    await expectStatus(403, `/api/v1/stations/${stationOne.body.data.id}`, {
      method: "PATCH",
      cookie,
      body: { name: "Denied", role: "ADMIN" },
    });
    await expectStatus(403, "/api/v1/sections", {
      method: "POST",
      cookie,
      body: {
        name: "Denied",
        fromStationId: stationOne.body.data.id,
        toStationId: stationTwo.body.data.id,
        distanceKm: 1,
        role: "ADMIN",
      },
    });
    await expectStatus(403, `/api/v1/sections/${section.body.data.id}`, {
      method: "PATCH",
      cookie,
      body: { distanceKm: 12, role: "ADMIN" },
    });
  }

  const bpl = await prisma.station.findUnique({ where: { code: "BPL" } });
  const existingSection = await prisma.section.findFirst({
    where: { OR: [{ fromStationId: bpl.id }, { toStationId: bpl.id }] },
  });
  const codeFilter = await expectStatus(200, "/api/v1/stations?code=bpl", {
    cookie: adminLogin.cookie,
  });
  check(codeFilter.body.data[0]?.code === "BPL", "Stage 2 Station code filter works");
  const nameFilter = await expectStatus(200, "/api/v1/stations?name=bhopal", {
    cookie: adminLogin.cookie,
  });
  check(nameFilter.body.data.length > 0, "Stage 2 Station name filter works");
  const zoneFilter = await expectStatus(
    200,
    "/api/v1/stations?zone=West%20Central%20Railway",
    { cookie: adminLogin.cookie },
  );
  check(zoneFilter.body.data.length > 0, "Stage 2 Station zone filter works");
  await expectStatus(200, `/api/v1/stations/${bpl.id}`, {
    cookie: adminLogin.cookie,
  });
  const fromFilter = await expectStatus(
    200,
    `/api/v1/sections?fromStationId=${existingSection.fromStationId}`,
    { cookie: adminLogin.cookie },
  );
  check(fromFilter.body.data.length > 0, "Stage 2 Section fromStation filter works");
  const toFilter = await expectStatus(
    200,
    `/api/v1/sections?toStationId=${existingSection.toStationId}`,
    { cookie: adminLogin.cookie },
  );
  check(toFilter.body.data.length > 0, "Stage 2 Section toStation filter works");
  const stationFilter = await expectStatus(
    200,
    `/api/v1/sections?stationId=${bpl.id}`,
    { cookie: adminLogin.cookie },
  );
  check(
    stationFilter.body.data.every(
      (item) => item.fromStationId === bpl.id || item.toStationId === bpl.id,
    ),
    "Stage 2 Section any-station filter and relationships work",
  );
  await expectStatus(400, "/api/v1/stations/not-an-id", {
    cookie: adminLogin.cookie,
  });
  await expectStatus(400, "/api/v1/sections?stationId=invalid", {
    cookie: adminLogin.cookie,
  });
  await expectStatus(404, "/api/v1/auth/register", {
    method: "POST",
    body: { role: "ADMIN" },
  });

  const trdUser = await prisma.user.findUnique({
    where: { email: "trd.user@example.com" },
  });
  originalTrdScope = {
    division: trdUser.division,
    zone: trdUser.zone,
    department: trdUser.department,
  };
  await prisma.user.update({ where: { id: trdUser.id }, data: { division: null } });
  await expectStatus(403, "/api/v1/stations", { cookie: trdLogin.cookie });
  await prisma.user.update({
    where: { id: trdUser.id },
    data: originalTrdScope,
  });
  originalTrdScope = null;

  const controllerUser = await prisma.user.findUnique({
    where: { email: "controller@example.com" },
  });
  originalControllerScope = {
    division: controllerUser.division,
    zone: controllerUser.zone,
  };
  await prisma.user.update({
    where: { id: controllerUser.id },
    data: { division: null },
  });
  await expectStatus(403, "/api/v1/sections", {
    cookie: controllerLogin.cookie,
  });
  await prisma.user.update({
    where: { id: controllerUser.id },
    data: originalControllerScope,
  });
  originalControllerScope = null;

  console.log(`Stage 3 verification completed: ${checksPassed} checks passed.`);
};

try {
  await main();
} finally {
  if (originalStActive !== undefined) {
    await prisma.user.updateMany({
      where: { email: "st.user@example.com" },
      data: { isActive: originalStActive },
    });
  }

  if (originalTrdScope) {
    await prisma.user.updateMany({
      where: { email: "trd.user@example.com" },
      data: originalTrdScope,
    });
  }

  if (originalControllerScope) {
    await prisma.user.updateMany({
      where: { email: "controller@example.com" },
      data: originalControllerScope,
    });
  }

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
