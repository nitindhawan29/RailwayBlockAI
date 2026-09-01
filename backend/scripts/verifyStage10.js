import "dotenv/config";
import http from "node:http";
import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";
import { getAiConfig } from "../src/config/ai.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
const jwtSecret = process.env.JWT_SECRET;
if (!demoPassword || !jwtSecret) {
  throw new Error(
    "DEMO_USER_PASSWORD and JWT_SECRET are required for Stage 10 verification",
  );
}

let checks = 0;
let mode = "healthy";
let receivedRequestId = null;
let upstreamServer;
let backendServer;
const originalAiUrl = process.env.AI_SERVICE_URL;
const originalTimeout = process.env.AI_REQUEST_TIMEOUT_MS;

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const check = (condition, message) => {
  assert(condition, message);
  checks += 1;
  console.log(`PASS ${checks}: ${message}`);
};
const listen = async (server) => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
};
const close = (server) =>
  server?.listening
    ? new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    : Promise.resolve();

const upstream = http.createServer((req, res) => {
  receivedRequestId = req.headers["x-request-id"] || null;
  const json = (status, body) => {
    res.writeHead(status, {
      "content-type": "application/json",
      "x-request-id": receivedRequestId || "missing",
    });
    res.end(JSON.stringify(body));
  };

  if (req.url === "/models/status") {
    return json(200, {
      success: true,
      models: {
        priority: { loaded: true, version: "priority-v1", internalPath: "C:\\models\\priority.pkl" },
        futureModel: { loaded: false },
      },
      pythonRuntime: "hidden",
    });
  }
  if (req.url !== "/health") return json(404, { detail: "not found" });

  if (mode === "timeout") {
    return setTimeout(
      () => json(200, { success: true, service: "railway-block-ai", status: "healthy" }),
      250,
    );
  }
  if (mode === "malformed") {
    return json(200, {
      success: true,
      service: "unrelated-service",
      status: "healthy",
    });
  }
  if (mode === "http500") {
    return json(500, {
      detail: "Traceback: pickle load failed at C:\\secret\\model.pkl",
    });
  }
  if (mode === "http422") {
    return json(422, { detail: [{ msg: "private Python validation detail" }] });
  }
  if (mode === "modelUnavailable") {
    return json(503, {
      code: "AI_MODEL_UNAVAILABLE",
      detail: "C:\\models\\missing.pkl",
    });
  }
  return json(200, {
    success: true,
    service: "railway-block-ai",
    status: "healthy",
    modelsLoaded: true,
    internalPath: "C:\\models",
  });
});

const request = async (baseUrl, pathname, { cookie, method = "GET", body } = {}) => {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      ...(cookie && { cookie }),
      ...(body !== undefined && { "content-type": "application/json" }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return {
    status: response.status,
    body: await response.json(),
    cookie:
      response.headers.getSetCookie?.()[0] || response.headers.get("set-cookie"),
  };
};
const login = async (baseUrl, email) => {
  const response = await request(baseUrl, "/api/v1/auth/login", {
    method: "POST",
    body: { email, password: demoPassword },
  });
  assert(response.status === 200, `${email} login failed`);
  return response.cookie.split(";", 1)[0];
};
const safeFailure = (response, status, code) => {
  const serialized = JSON.stringify(response.body);
  return (
    response.status === status &&
    response.body.success === false &&
    response.body.code === code &&
    !/Axios|ECONNREFUSED|Traceback|pickle|C:\\\\/i.test(serialized)
  );
};

try {
  const upstreamPort = await listen(upstream);
  upstreamServer = upstream;
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${upstreamPort}`;
  process.env.AI_REQUEST_TIMEOUT_MS = "1000";

  backendServer = http.createServer(app);
  const backendPort = await listen(backendServer);
  const baseUrl = `http://127.0.0.1:${backendPort}`;

  const config = getAiConfig();
  check(config.serviceUrl === process.env.AI_SERVICE_URL && config.timeoutMs === 1000, "central AI configuration parses URL and timeout");
  let invalidConfigRejected = false;
  try {
    getAiConfig({ AI_SERVICE_URL: "file:///tmp/model.pkl", AI_REQUEST_TIMEOUT_MS: "0" });
  } catch (error) {
    invalidConfigRejected = error.status === 500 && error.message.startsWith("Invalid AI configuration");
  }
  check(invalidConfigRejected, "invalid AI configuration fails clearly");

  mode = "healthy";
  let response = await request(baseUrl, "/api/v1/ai/health");
  check(response.status === 200 && response.body.data.aiService === "healthy", "healthy upstream is normalized through the Node route");
  check(response.body.data.modelsLoaded === true && !JSON.stringify(response.body).includes("internalPath"), "health exposes only safe normalized fields");
  check(typeof receivedRequestId === "string" && /^[0-9a-f-]{36}$/i.test(receivedRequestId), "AI call sends a UUID X-Request-Id header");
  check(response.body.data.requestId === receivedRequestId, "backend response preserves the AI request trace ID");

  response = await request(baseUrl, "/api/v1/ai/status");
  check(response.status === 401, "model status requires authentication");
  const [adminCookie, controllerCookie, departmentCookie] = await Promise.all([
    login(baseUrl, "admin@example.com"),
    login(baseUrl, "controller@example.com"),
    login(baseUrl, "engineering.user@example.com"),
  ]);
  response = await request(baseUrl, "/api/v1/ai/status", { cookie: departmentCookie });
  check(response.status === 403, "department users cannot access detailed model status");
  response = await request(baseUrl, "/api/v1/ai/status", { cookie: adminCookie });
  check(
    response.status === 200 &&
      response.body.data.models.priority.version === "priority-v1" &&
      response.body.data.models.futureModel.loaded === false,
    "ADMIN receives validated additive model status",
  );
  check(!JSON.stringify(response.body).includes("internalPath"), "model status strips upstream implementation details");
  response = await request(baseUrl, "/api/v1/ai/status", { cookie: controllerCookie });
  check(response.status === 200, "CONTROLLER can access detailed model status");

  mode = "malformed";
  response = await request(baseUrl, "/api/v1/ai/health");
  check(safeFailure(response, 502, "AI_BAD_RESPONSE"), "malformed HTTP 200 becomes AI_BAD_RESPONSE");

  mode = "http500";
  response = await request(baseUrl, "/api/v1/ai/health");
  check(safeFailure(response, 502, "AI_REQUEST_FAILED"), "upstream HTTP 500 becomes a safe AI_REQUEST_FAILED");

  mode = "http422";
  response = await request(baseUrl, "/api/v1/ai/health");
  check(safeFailure(response, 502, "AI_REQUEST_FAILED"), "upstream HTTP 4xx/422 becomes a safe AI_REQUEST_FAILED");

  mode = "modelUnavailable";
  response = await request(baseUrl, "/api/v1/ai/health");
  check(safeFailure(response, 503, "AI_MODEL_UNAVAILABLE"), "known unavailable model condition has a controlled mapping");

  mode = "timeout";
  process.env.AI_REQUEST_TIMEOUT_MS = "50";
  response = await request(baseUrl, "/api/v1/ai/health");
  check(safeFailure(response, 504, "AI_TIMEOUT"), "slow upstream is aborted and normalized to AI_TIMEOUT");

  const closedServer = http.createServer();
  const closedPort = await listen(closedServer);
  await close(closedServer);
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${closedPort}`;
  process.env.AI_REQUEST_TIMEOUT_MS = "250";
  response = await request(baseUrl, "/api/v1/ai/health");
  check(safeFailure(response, 503, "AI_SERVICE_UNAVAILABLE"), "offline upstream becomes AI_SERVICE_UNAVAILABLE without crashing Node");

  response = await request(baseUrl, "/api/v1/health");
  check(response.status === 200 && response.body.success === true, "core Node/PostgreSQL health stays independent while AI is offline");
  response = await request(baseUrl, "/");
  check(response.status === 200, "backend remains responsive after every AI failure mode");

  console.log(`Stage 10 verification passed (${checks} checks).`);
} finally {
  if (originalAiUrl === undefined) delete process.env.AI_SERVICE_URL;
  else process.env.AI_SERVICE_URL = originalAiUrl;
  if (originalTimeout === undefined) delete process.env.AI_REQUEST_TIMEOUT_MS;
  else process.env.AI_REQUEST_TIMEOUT_MS = originalTimeout;
  await Promise.all([close(backendServer), close(upstreamServer)]);
  await prisma.$disconnect();
}
