import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
const jwtSecret = process.env.JWT_SECRET;

if (!demoPassword || !jwtSecret) {
  throw new Error(
    "DEMO_USER_PASSWORD and JWT_SECRET are required for Stage 7 verification",
  );
}

const suffix = `${Date.now()}`;
const prefix = `S7TEST_${suffix}_`;
let sequence = 0;
let server;
let baseUrl;
let checksPassed = 0;
let delhiSection;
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

const trainPath = "/api/v1/train-movements";
const freightPath = "/api/v1/freight-forecasts";
const items = (response) => response.body.data.items;
const ids = (response) => items(response).map(({ id }) => id).sort((a, b) => a - b);

const trainBody = (sectionId, overrides = {}) => {
  sequence += 1;
  return {
    movementId: `${prefix}MOV_${sequence}`,
    trainId: `${prefix}TRAIN_${sequence}`,
    trainClass: "Passenger",
    priorityCategory: "NORMAL",
    sectionId,
    direction: "UP",
    entryTime: "2026-09-04T01:10:00.000Z",
    exitTime: "2026-09-04T01:28:00.000Z",
    delayMinutes: 0,
    source: "SYNTHETIC",
    ...overrides,
  };
};

const freightBody = (sectionId, overrides = {}) => {
  sequence += 1;
  return {
    forecastId: `${prefix}FF_${sequence}`,
    trainId: `${prefix}FRT_${sequence}`,
    sectionId,
    direction: "DN",
    entryTime: "2026-09-05T03:10:00.000Z",
    exitTime: "2026-09-05T04:05:00.000Z",
    confidence: 0.82,
    delayMinutes: 20,
    forecastGeneratedAt: "2026-09-01T20:00:00.000Z",
    source: "SYNTHETIC",
    ...overrides,
  };
};

const postTrain = (cookie, body, status = 201) =>
  expectStatus(status, trainPath, { method: "POST", cookie, body });

const postFreight = (cookie, body, status = 201) =>
  expectStatus(status, freightPath, { method: "POST", cookie, body });

const verifyListValidation = async (path, cookie, entity) => {
  const cases = [
    [{ page: 0 }, "page=0"],
    [{ limit: 0 }, "limit=0"],
    [{ limit: 101 }, "limit=101"],
    [{ limit: 999999999999 }, "huge limit"],
    [{ sortBy: "sectionId" }, "unsupported sortBy"],
    [{ sortOrder: "sideways" }, "unsupported sortOrder"],
    [{ from: "bad-date" }, "malformed from"],
    [{ to: "10:12" }, "malformed to"],
    [
      {
        from: "2026-09-03T03:00:00.000Z",
        to: "2026-09-03T03:00:00.000Z",
      },
      "equal from/to",
    ],
    [
      {
        from: "2026-09-03T04:00:00.000Z",
        to: "2026-09-03T03:00:00.000Z",
      },
      "reversed from/to",
    ],
    [{ unsupported: "value" }, "unsupported filter"],
    [{ direction: "SIDE" }, "invalid direction"],
    [{ sectionId: "abc" }, "invalid sectionId"],
  ];
  cases.push(
    entity === "train"
      ? [{ source: "GOODS_FORECAST" }, "invalid train source"]
      : [{ source: "TIMETABLE" }, "invalid freight source"],
  );
  if (entity === "freight") {
    cases.push(
      [{ minConfidence: -0.1 }, "negative minConfidence"],
      [{ minConfidence: 1.1 }, "excess minConfidence"],
      [{ minConfidence: "NaN" }, "non-numeric minConfidence"],
    );
  }

  for (const [query, label] of cases) {
    await expectStatus(400, withQuery(path, query), { cookie });
    check(true, `${entity} list rejects ${label}`);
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

  const bplSection = await prisma.section.findFirst({
    where: {
      fromStation: { is: { code: "BPL" } },
      toStation: { is: { code: "RKMP" } },
    },
  });
  assert(bplSection, "BPL-RKMP seed section is required");

  delhiStations = await Promise.all([
    prisma.station.create({
      data: {
        code: `D${suffix.slice(-5)}A`,
        name: `${prefix}Delhi A`,
        division: "Delhi",
        zone: "NR",
      },
    }),
    prisma.station.create({
      data: {
        code: `D${suffix.slice(-5)}B`,
        name: `${prefix}Delhi B`,
        division: "Delhi",
        zone: "NR",
      },
    }),
  ]);
  delhiSection = await prisma.section.create({
    data: {
      name: `${prefix}Delhi section`,
      fromStationId: delhiStations[0].id,
      toStationId: delhiStations[1].id,
      distanceKm: 10,
    },
  });
  const outsideTrain = await prisma.trainMovement.create({
    data: {
      movementId: `${prefix}OUTSIDE_MOV`,
      trainId: `${prefix}OUTSIDE_TRAIN`,
      trainClass: "Passenger",
      sectionId: delhiSection.id,
      entryTime: new Date("2026-09-04T08:00:00.000Z"),
      exitTime: new Date("2026-09-04T08:20:00.000Z"),
      source: "SYNTHETIC",
    },
  });
  const outsideFreight = await prisma.freightForecast.create({
    data: {
      forecastId: `${prefix}OUTSIDE_FF`,
      trainId: `${prefix}OUTSIDE_FRT`,
      sectionId: delhiSection.id,
      entryTime: new Date("2026-09-04T09:00:00.000Z"),
      exitTime: new Date("2026-09-04T09:40:00.000Z"),
      source: "SYNTHETIC",
    },
  });

  await expectStatus(401, trainPath);
  await expectStatus(401, freightPath);
  await postTrain(engineeringCookie, trainBody(bplSection.id), 403);
  await postTrain(controllerCookie, trainBody(bplSection.id), 403);
  await postFreight(stCookie, freightBody(bplSection.id), 403);
  await postFreight(controllerCookie, freightBody(bplSection.id), 403);

  const validTrainBody = trainBody(bplSection.id, {
    entryTime: "2026-09-02T01:10:00+05:30",
    exitTime: "2026-09-02T01:28:00+05:30",
  });
  const validTrain = await postTrain(adminCookie, validTrainBody);
  check(
    validTrain.body.data.occupancyDurationMin === 18,
    "train response derives exact occupancy duration",
  );
  check(
    validTrain.body.data.section.fromStation.code === "BPL" &&
      validTrain.body.data.section.toStation.code === "RKMP",
    "train response includes Section endpoint stations",
  );
  const persistedTrain = await prisma.trainMovement.findUnique({
    where: { id: validTrain.body.data.id },
  });
  check(
    !Object.hasOwn(persistedTrain, "occupancyDurationMin"),
    "train occupancy duration is not persisted",
  );

  const midnightTrain = await postTrain(
    adminCookie,
    trainBody(bplSection.id, {
      entryTime: "2026-09-02T23:50:00+05:30",
      exitTime: "2026-09-03T00:25:00+05:30",
    }),
  );
  check(
    midnightTrain.body.data.occupancyDurationMin === 35,
    "cross-midnight train interval is accepted",
  );

  for (const field of ["trainId", "trainClass", "sectionId"]) {
    const body = trainBody(bplSection.id);
    delete body[field];
    await postTrain(adminCookie, body, 400);
  }
  await postTrain(
    adminCookie,
    trainBody(bplSection.id, { sectionId: 2147483647 }),
    404,
  );

  const invalidTrainBodies = [
    [
      { direction: "SIDE" },
      "invalid train direction",
    ],
    [{ entryTime: "not-a-date" }, "malformed train entryTime"],
    [{ exitTime: "2026-09-05" }, "date-only train exitTime"],
    [{ entryTime: "10:12" }, "time-only train entryTime"],
    [
      {
        entryTime: "2026-09-04T01:10:00",
      },
      "timezone-less train entryTime",
    ],
    [
      {
        entryTime: "2026-09-04T01:10:00.000Z",
        exitTime: "2026-09-04T01:10:00.000Z",
      },
      "equal train interval",
    ],
    [
      {
        entryTime: "2026-09-04T02:10:00.000Z",
        exitTime: "2026-09-04T01:10:00.000Z",
      },
      "reversed train interval",
    ],
    [{ delayMinutes: -1 }, "negative train delay"],
    [{ delayMinutes: 1.5 }, "decimal train delay"],
    [{ delayMinutes: "2" }, "string train delay"],
    [{ source: "GOODS_FORECAST" }, "freight-only source on train"],
    [{ extraField: true }, "unknown train field"],
  ];
  for (const [overrides, label] of invalidTrainBodies) {
    await postTrain(adminCookie, trainBody(bplSection.id, overrides), 400);
    check(true, `${label} is rejected`);
  }
  await postTrain(adminCookie, validTrainBody, 409);
  await postTrain(
    adminCookie,
    { ...validTrainBody, movementId: `${prefix}LOGICAL_DUPLICATE` },
    409,
  );

  const overlapTrainSpecs = [
    ["A", "2026-09-03T00:50:00.000Z", "2026-09-03T01:15:00.000Z"],
    ["B", "2026-09-03T01:30:00.000Z", "2026-09-03T01:50:00.000Z"],
    ["C", "2026-09-03T02:50:00.000Z", "2026-09-03T03:20:00.000Z"],
    ["D", "2026-09-03T03:00:00.000Z", "2026-09-03T03:20:00.000Z"],
    ["E", "2026-09-03T00:20:00.000Z", "2026-09-03T01:00:00.000Z"],
  ];
  const overlapTrainIds = new Map();
  for (const [label, entryTime, exitTime] of overlapTrainSpecs) {
    const response = await postTrain(
      adminCookie,
      trainBody(bplSection.id, {
        movementId: `${prefix}OVT_MOV_${label}`,
        trainId: `${prefix}OVT_${label}`,
        trainClass: "OverlapClass",
        priorityCategory: "WINDOW_TEST",
        direction: label === "B" ? "DN" : "UP",
        entryTime,
        exitTime,
      }),
    );
    overlapTrainIds.set(label, response.body.data.id);
  }

  const overlapTrainQuery = withQuery(trainPath, {
    sectionId: bplSection.id,
    trainId: `${prefix}OVT_`,
    from: "2026-09-03T01:00:00.000Z",
    to: "2026-09-03T03:00:00.000Z",
    limit: 100,
  });
  const overlapTrains = await expectStatus(200, overlapTrainQuery, {
    cookie: engineeringCookie,
  });
  check(
    ids(overlapTrains).join(",") ===
      ["A", "B", "C"]
        .map((label) => overlapTrainIds.get(label))
        .sort((a, b) => a - b)
        .join(","),
    "train overlap includes partial/full intervals and excludes touching boundaries",
  );
  const trainFromOnly = await expectStatus(
    200,
    withQuery(trainPath, {
      trainId: `${prefix}OVT_`,
      from: "2026-09-03T03:00:00.000Z",
      limit: 100,
    }),
    { cookie: controllerCookie },
  );
  check(
    ids(trainFromOnly).join(",") ===
      ["C", "D"]
        .map((label) => overlapTrainIds.get(label))
        .sort((a, b) => a - b)
        .join(","),
    "train from-only filter uses exitTime > from",
  );
  const trainToOnly = await expectStatus(
    200,
    withQuery(trainPath, {
      trainId: `${prefix}OVT_`,
      to: "2026-09-03T01:00:00.000Z",
      limit: 100,
    }),
    { cookie: trdCookie },
  );
  check(
    ids(trainToOnly).join(",") ===
      ["A", "E"]
        .map((label) => overlapTrainIds.get(label))
        .sort((a, b) => a - b)
        .join(","),
    "train to-only filter uses entryTime < to",
  );

  const trainFilterCases = [
    [{ sectionId: bplSection.id }, "sectionId", 5],
    [{ trainId: `${prefix}ovt_` }, "case-insensitive trainId", 5],
    [{ trainClass: "overlapclass" }, "trainClass", 5],
    [{ priorityCategory: "window_test" }, "priorityCategory", 5],
    [{ direction: "DN", trainId: `${prefix}OVT_` }, "direction", 1],
    [{ source: "SYNTHETIC", trainId: `${prefix}OVT_` }, "source", 5],
  ];
  for (const [query, label, minimum] of trainFilterCases) {
    const response = await expectStatus(
      200,
      withQuery(trainPath, { ...query, limit: 100 }),
      { cookie: stCookie },
    );
    check(items(response).length >= minimum, `train ${label} filter is applied`);
  }

  const scopedTrainQueries = await Promise.all(
    [controllerCookie, engineeringCookie, stCookie, trdCookie].map((cookie) =>
      request(
        withQuery(trainPath, {
          sectionId: bplSection.id,
          trainId: `${prefix}OVT_`,
          limit: 100,
        }),
        { cookie },
      ),
    ),
  );
  check(
    scopedTrainQueries.every(({ status }) => status === 200),
    "all Bhopal read roles can list train traffic",
  );
  check(
    scopedTrainQueries
      .map((response) => ids(response).join(","))
      .every((value, _index, values) => value === values[0]),
    "department does not filter train traffic",
  );
  await expectStatus(
    403,
    withQuery(trainPath, { sectionId: delhiSection.id }),
    { cookie: engineeringCookie },
  );
  await expectStatus(403, `${trainPath}/${outsideTrain.id}`, {
    cookie: controllerCookie,
  });
  await expectStatus(400, `${trainPath}/abc`, { cookie: controllerCookie });
  await expectStatus(404, `${trainPath}/2147483647`, {
    cookie: controllerCookie,
  });
  const trainById = await expectStatus(
    200,
    `${trainPath}/${validTrain.body.data.id}`,
    { cookie: engineeringCookie },
  );
  check(
    trainById.body.data.occupancyDurationMin === 18,
    "authorized train GET-by-ID includes derived duration",
  );

  const pagedTrains = await expectStatus(
    200,
    withQuery(trainPath, {
      trainId: `${prefix}OVT_`,
      page: 2,
      limit: 2,
      sortBy: "trainId",
      sortOrder: "desc",
    }),
    { cookie: controllerCookie },
  );
  check(
    pagedTrains.body.data.pagination.page === 2 &&
      pagedTrains.body.data.pagination.limit === 2 &&
      pagedTrains.body.data.pagination.total === 5 &&
      pagedTrains.body.data.pagination.totalPages === 3 &&
      items(pagedTrains).length === 2,
    "train pagination metadata uses the exact filtered count",
  );
  check(
    items(pagedTrains)[0].trainId > items(pagedTrains)[1].trainId,
    "train safe sorting supports trainId desc",
  );
  const defaultTrainList = await expectStatus(200, trainPath, {
    cookie: controllerCookie,
  });
  check(
    defaultTrainList.body.data.pagination.page === 1 &&
      defaultTrainList.body.data.pagination.limit === 20,
    "train pagination defaults to page 1 and limit 20",
  );

  const patchedTrain = await expectStatus(
    200,
    `${trainPath}/${validTrain.body.data.id}`,
    {
      method: "PATCH",
      cookie: adminCookie,
      body: { delayMinutes: 7, trainClass: "Express", direction: "DN" },
    },
  );
  check(
    patchedTrain.body.data.delayMinutes === 7 &&
      patchedTrain.body.data.trainClass === "Express" &&
      patchedTrain.body.data.direction === "DN",
    "Admin can PATCH mutable train fields",
  );
  await expectStatus(403, `${trainPath}/${validTrain.body.data.id}`, {
    method: "PATCH",
    cookie: engineeringCookie,
    body: { delayMinutes: 8 },
  });
  await expectStatus(403, `${trainPath}/${validTrain.body.data.id}`, {
    method: "PATCH",
    cookie: controllerCookie,
    body: { delayMinutes: 8 },
  });
  await expectStatus(400, `${trainPath}/${validTrain.body.data.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { entryTime: "2026-09-02T02:00:00+05:30" },
  });
  await expectStatus(400, `${trainPath}/${validTrain.body.data.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { delayMinutes: -1 },
  });
  await expectStatus(404, `${trainPath}/${validTrain.body.data.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { sectionId: 2147483647 },
  });
  await expectStatus(400, `${trainPath}/${validTrain.body.data.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { movementId: `${prefix}IMMUTABLE` },
  });
  await expectStatus(400, `${trainPath}/${validTrain.body.data.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: {},
  });
  await expectStatus(409, `${trainPath}/${overlapTrainIds.get("B")}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: {
      trainId: `${prefix}OVT_A`,
      entryTime: "2026-09-03T00:50:00.000Z",
    },
  });
  await expectStatus(404, `${trainPath}/${validTrain.body.data.id}`, {
    method: "DELETE",
    cookie: adminCookie,
  });

  const validFreight = await postFreight(
    adminCookie,
    freightBody(bplSection.id, {
      entryTime: "2026-09-02T03:10:00+05:30",
      exitTime: "2026-09-02T04:05:00+05:30",
      source: "GOODS_FORECAST",
    }),
  );
  check(
    validFreight.body.data.occupancyDurationMin === 55,
    "freight response derives exact occupancy duration",
  );
  check(
    validFreight.body.data.section.fromStation.code === "BPL",
    "freight response includes Section endpoint stations",
  );
  const persistedFreight = await prisma.freightForecast.findUnique({
    where: { id: validFreight.body.data.id },
  });
  check(
    !Object.hasOwn(persistedFreight, "occupancyDurationMin"),
    "freight occupancy duration is not persisted",
  );

  const confidenceZero = await postFreight(
    adminCookie,
    freightBody(bplSection.id, { confidence: 0 }),
  );
  check(confidenceZero.body.data.confidence === 0, "freight confidence 0 is accepted");
  const confidenceOne = await postFreight(
    adminCookie,
    freightBody(bplSection.id, { confidence: 1 }),
  );
  check(confidenceOne.body.data.confidence === 1, "freight confidence 1 is accepted");
  const confidenceNull = await postFreight(
    adminCookie,
    freightBody(bplSection.id, { confidence: null }),
  );
  check(confidenceNull.body.data.confidence === null, "null freight confidence is accepted");
  const omittedConfidenceBody = freightBody(bplSection.id);
  delete omittedConfidenceBody.confidence;
  const omittedConfidence = await postFreight(adminCookie, omittedConfidenceBody);
  check(
    omittedConfidence.body.data.confidence === null,
    "omitted freight confidence is accepted",
  );

  for (const [overrides, label, expectedStatus = 400] of [
    [{ confidence: -0.01 }, "confidence below zero"],
    [{ confidence: 1.01 }, "confidence above one"],
    [{ confidence: "0.8" }, "non-number confidence"],
    [{ forecastGeneratedAt: "2026-09-01" }, "invalid forecastGeneratedAt"],
    [{ source: "TIMETABLE" }, "passenger-only freight source"],
    [{ delayMinutes: -1 }, "negative freight delay"],
    [{ direction: "SIDE" }, "invalid freight direction"],
    [
      {
        entryTime: "2026-09-05T04:05:00.000Z",
        exitTime: "2026-09-05T04:05:00.000Z",
      },
      "equal freight interval",
    ],
    [{ sectionId: 2147483647 }, "missing freight Section", 404],
  ]) {
    await postFreight(
      adminCookie,
      freightBody(bplSection.id, overrides),
      expectedStatus,
    );
    check(true, `${label} is rejected`);
  }
  const duplicateFreightBody = freightBody(bplSection.id);
  await postFreight(adminCookie, duplicateFreightBody);
  await postFreight(adminCookie, duplicateFreightBody, 409);

  const overlapFreightSpecs = [
    ["A", "2026-09-06T00:50:00.000Z", "2026-09-06T01:15:00.000Z"],
    ["B", "2026-09-06T01:30:00.000Z", "2026-09-06T01:50:00.000Z"],
    ["C", "2026-09-06T02:50:00.000Z", "2026-09-06T03:20:00.000Z"],
    ["D", "2026-09-06T03:00:00.000Z", "2026-09-06T03:20:00.000Z"],
    ["E", "2026-09-06T00:20:00.000Z", "2026-09-06T01:00:00.000Z"],
  ];
  const overlapFreightIds = new Map();
  for (const [label, entryTime, exitTime] of overlapFreightSpecs) {
    const response = await postFreight(
      adminCookie,
      freightBody(bplSection.id, {
        forecastId: `${prefix}OVF_FF_${label}`,
        trainId: `${prefix}OVF_${label}`,
        direction: label === "C" ? "UP" : "DN",
        entryTime,
        exitTime,
        confidence: 0.5 + overlapFreightIds.size / 10,
      }),
    );
    overlapFreightIds.set(label, response.body.data.id);
  }
  const overlapFreight = await expectStatus(
    200,
    withQuery(freightPath, {
      sectionId: bplSection.id,
      trainId: `${prefix}OVF_`,
      from: "2026-09-06T01:00:00.000Z",
      to: "2026-09-06T03:00:00.000Z",
      limit: 100,
    }),
    { cookie: engineeringCookie },
  );
  check(
    ids(overlapFreight).join(",") ===
      ["A", "B", "C"]
        .map((label) => overlapFreightIds.get(label))
        .sort((a, b) => a - b)
        .join(","),
    "freight overlap uses strict interval intersection and excludes boundaries",
  );
  const freightFromOnly = await expectStatus(
    200,
    withQuery(freightPath, {
      trainId: `${prefix}OVF_`,
      from: "2026-09-06T03:00:00.000Z",
      limit: 100,
    }),
    { cookie: controllerCookie },
  );
  check(
    ids(freightFromOnly).join(",") ===
      ["C", "D"]
        .map((label) => overlapFreightIds.get(label))
        .sort((a, b) => a - b)
        .join(","),
    "freight from-only filter uses exitTime > from",
  );
  const freightToOnly = await expectStatus(
    200,
    withQuery(freightPath, {
      trainId: `${prefix}OVF_`,
      to: "2026-09-06T01:00:00.000Z",
      limit: 100,
    }),
    { cookie: trdCookie },
  );
  check(
    ids(freightToOnly).join(",") ===
      ["A", "E"]
        .map((label) => overlapFreightIds.get(label))
        .sort((a, b) => a - b)
        .join(","),
    "freight to-only filter uses entryTime < to",
  );

  const confidenceFilter = await expectStatus(
    200,
    withQuery(freightPath, {
      trainId: `${prefix}OVF_`,
      minConfidence: 0.7,
      limit: 100,
    }),
    { cookie: stCookie },
  );
  check(
    items(confidenceFilter).length === 3 &&
      items(confidenceFilter).every(({ confidence }) => confidence >= 0.7),
    "freight minConfidence filter is applied",
  );
  const freightDirection = await expectStatus(
    200,
    withQuery(freightPath, {
      trainId: `${prefix}OVF_`,
      direction: "UP",
      source: "SYNTHETIC",
      sectionId: bplSection.id,
      limit: 100,
    }),
    { cookie: engineeringCookie },
  );
  check(
    items(freightDirection).length === 1 &&
      items(freightDirection)[0].id === overlapFreightIds.get("C"),
    "freight section/train/direction/source filters combine",
  );

  const scopedFreightQueries = await Promise.all(
    [controllerCookie, engineeringCookie, stCookie, trdCookie].map((cookie) =>
      request(
        withQuery(freightPath, {
          trainId: `${prefix}OVF_`,
          limit: 100,
        }),
        { cookie },
      ),
    ),
  );
  check(
    scopedFreightQueries.every(({ status }) => status === 200),
    "all Bhopal read roles can list freight traffic",
  );
  check(
    scopedFreightQueries
      .map((response) => ids(response).join(","))
      .every((value, _index, values) => value === values[0]),
    "department does not filter freight traffic",
  );
  await expectStatus(
    403,
    withQuery(freightPath, { sectionId: delhiSection.id }),
    { cookie: trdCookie },
  );
  await expectStatus(403, `${freightPath}/${outsideFreight.id}`, {
    cookie: controllerCookie,
  });
  await expectStatus(400, `${freightPath}/abc`, { cookie: controllerCookie });
  await expectStatus(404, `${freightPath}/2147483647`, {
    cookie: controllerCookie,
  });
  const freightById = await expectStatus(
    200,
    `${freightPath}/${validFreight.body.data.id}`,
    { cookie: engineeringCookie },
  );
  check(
    freightById.body.data.occupancyDurationMin === 55,
    "authorized freight GET-by-ID includes derived duration",
  );

  const pagedFreight = await expectStatus(
    200,
    withQuery(freightPath, {
      trainId: `${prefix}OVF_`,
      page: 2,
      limit: 2,
      sortBy: "exitTime",
      sortOrder: "desc",
    }),
    { cookie: controllerCookie },
  );
  check(
    pagedFreight.body.data.pagination.total === 5 &&
      pagedFreight.body.data.pagination.totalPages === 3 &&
      items(pagedFreight).length === 2,
    "freight pagination metadata uses the exact filtered count",
  );
  check(
    new Date(items(pagedFreight)[0].exitTime) >=
      new Date(items(pagedFreight)[1].exitTime),
    "freight safe sorting supports exitTime desc",
  );
  const defaultFreightList = await expectStatus(200, freightPath, {
    cookie: controllerCookie,
  });
  check(
    defaultFreightList.body.data.pagination.page === 1 &&
      defaultFreightList.body.data.pagination.limit === 20,
    "freight pagination defaults to page 1 and limit 20",
  );

  const patchedFreight = await expectStatus(
    200,
    `${freightPath}/${validFreight.body.data.id}`,
    {
      method: "PATCH",
      cookie: adminCookie,
      body: { confidence: 0.91, delayMinutes: 25, direction: "UP" },
    },
  );
  check(
    patchedFreight.body.data.confidence === 0.91 &&
      patchedFreight.body.data.delayMinutes === 25 &&
      patchedFreight.body.data.direction === "UP",
    "Admin can PATCH mutable freight fields",
  );
  await expectStatus(403, `${freightPath}/${validFreight.body.data.id}`, {
    method: "PATCH",
    cookie: trdCookie,
    body: { delayMinutes: 2 },
  });
  await expectStatus(403, `${freightPath}/${validFreight.body.data.id}`, {
    method: "PATCH",
    cookie: controllerCookie,
    body: { delayMinutes: 2 },
  });
  await expectStatus(400, `${freightPath}/${validFreight.body.data.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { entryTime: "2026-09-02T05:00:00+05:30" },
  });
  await expectStatus(400, `${freightPath}/${validFreight.body.data.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { confidence: 2 },
  });
  await expectStatus(404, `${freightPath}/${validFreight.body.data.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { sectionId: 2147483647 },
  });
  await expectStatus(400, `${freightPath}/${validFreight.body.data.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { forecastId: `${prefix}IMMUTABLE_FF` },
  });
  await expectStatus(404, `${freightPath}/${validFreight.body.data.id}`, {
    method: "DELETE",
    cookie: adminCookie,
  });

  await verifyListValidation(trainPath, controllerCookie, "train");
  await verifyListValidation(freightPath, controllerCookie, "freight");

  const [seedTrains, seedFreight] = await Promise.all([
    prisma.trainMovement.findMany({
      where: { movementId: { startsWith: "SEED_MOV_" } },
    }),
    prisma.freightForecast.findMany({
      where: { forecastId: { startsWith: "SEED_FF_" } },
    }),
  ]);
  check(seedTrains.length === 10, "seed contains exactly 10 Stage 7 train movements");
  check(seedFreight.length === 6, "seed contains exactly 6 Stage 7 freight forecasts");
  check(
    seedTrains.every(({ source }) => source === "SYNTHETIC") &&
      seedFreight.every(({ source }) => source === "SYNTHETIC"),
    "all Stage 7 seed traffic is marked SYNTHETIC",
  );
  check(
    new Set(seedTrains.map(({ sectionId }) => sectionId)).size >= 2 &&
      new Set(seedFreight.map(({ sectionId }) => sectionId)).size >= 2,
    "Stage 7 seed traffic spans at least two Sections",
  );
  const seedTimes = [...seedTrains, ...seedFreight].flatMap((record) => [
    record.entryTime,
    record.exitTime,
  ]);
  check(
    seedTimes.every(
      (date) =>
        date >= new Date("2026-09-01T00:00:00.000Z") &&
        date < new Date("2026-09-08T00:00:00.000Z"),
    ),
    "Stage 7 seed occupancy stays within the fixed September 1-7 horizon",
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
  await expectStatus(200, "/api/v1/auth/me", { cookie: controllerCookie });
  await expectStatus(404, "/api/v1/does-not-exist");

  console.log(`Stage 7 verification passed: ${checksPassed}/${checksPassed} checks`);
};

try {
  await main();
} finally {
  await prisma.trainMovement.deleteMany({
    where: { movementId: { startsWith: prefix } },
  });
  await prisma.freightForecast.deleteMany({
    where: { forecastId: { startsWith: prefix } },
  });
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
