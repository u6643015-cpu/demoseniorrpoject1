const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { once } = require("node:events");

process.env.NODE_ENV = "test";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/twar-mal-test";
process.env.MONGODB_DB = "twar-mal-test";
process.env.JWT_SECRET = "unit-test-secret-that-is-long-enough-123456";
process.env.FRONTEND_ORIGINS = "http://example.test";

const { app, ObjectId, resolveDatabaseName, setDatabase, userCollectionName } = require("../backend/server.js");
const accounts = new Map();

const users = {
  async insertOne(user) {
    if (accounts.has(user.email)) {
      const error = new Error("Duplicate email");
      error.code = 11000;
      throw error;
    }
    user._id = new ObjectId();
    accounts.set(user.email, user);
    return { insertedId: user._id };
  },
  async findOne(query) {
    if (query.email) return accounts.get(query.email) || null;
    return [...accounts.values()].find((user) => user._id.equals(query._id)) || null;
  },
  async updateOne(filter, update) {
    const user = [...accounts.values()].find((candidate) =>
      candidate._id.equals(filter._id) && candidate.sessionVersion === filter.sessionVersion
    );
    if (user) user.sessionVersion += update.$inc.sessionVersion;
    return { modifiedCount: user ? 1 : 0 };
  }
};

setDatabase({
  collection(name) {
    assert.equal(name, "user_login");
    return users;
  }
});
let server;
let baseUrl;

before(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server?.listening) await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

test("health endpoint reports readiness without exposing configuration", async () => {
  const response = await fetch(`${baseUrl}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("native MongoDB driver targets the existing user_login collection", () => {
  assert.equal(userCollectionName, "user_login");
});

test("database name comes from explicit config or the URI database path", () => {
  assert.equal(resolveDatabaseName("mongodb+srv://cluster.example/atlas-db", ""), "atlas-db");
  assert.equal(resolveDatabaseName("mongodb+srv://cluster.example/", "atlas-db"), "atlas-db");
  assert.throws(
    () => resolveDatabaseName("mongodb+srv://cluster.example/", ""),
    /MONGODB_DB/
  );
});

test("signup validates fields before accessing the database", async () => {
  const response = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://example.test"
    },
    body: JSON.stringify({ name: "A", email: "traveler@example.test", password: "short" })
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /name between 2 and 80/i);
});

test("login rejects malformed credentials with a generic error", async () => {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://example.test"
    },
    body: JSON.stringify({ email: "not-an-email", password: "secret" })
  });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "Email or password is incorrect." });
});

test("account mutations reject origins outside the configured allowlist", async () => {
  const response = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://untrusted.example"
    },
    body: JSON.stringify({ name: "Traveler", email: "traveler@example.test", password: "password123" })
  });
  assert.equal(response.status, 403);
});

test("signup, login, current-user lookup, and logout complete a secure session flow", async () => {
  const signupResponse = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://example.test"
    },
    body: JSON.stringify({
      name: "Test Traveler",
      email: "  TRAVELER@example.test ",
      password: "a-unique-test-password"
    })
  });
  assert.equal(signupResponse.status, 201);
  const signupBody = await signupResponse.json();
  assert.equal(signupBody.user.name, "Test Traveler");
  assert.equal(signupBody.user.email, "traveler@example.test");
  assert.match(signupBody.user.id, /^[a-f\d]{24}$/i);
  const signupCookie = signupResponse.headers.get("set-cookie");
  assert.match(signupCookie, /HttpOnly/i);
  assert.match(signupCookie, /SameSite=Lax/i);
  assert.doesNotMatch(JSON.stringify(signupBody), /password/i);

  const duplicateResponse = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://example.test"
    },
    body: JSON.stringify({
      name: "Another Traveler",
      email: "traveler@example.test",
      password: "another-test-password"
    })
  });
  assert.equal(duplicateResponse.status, 409);

  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://example.test"
    },
    body: JSON.stringify({ email: "traveler@example.test", password: "a-unique-test-password" })
  });
  assert.equal(loginResponse.status, 200);
  const loginCookie = loginResponse.headers.get("set-cookie").split(";")[0];

  const currentUserResponse = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: loginCookie }
  });
  assert.equal(currentUserResponse.status, 200);
  assert.equal((await currentUserResponse.json()).user.email, "traveler@example.test");

  const logoutResponse = await fetch(`${baseUrl}/api/auth/logout`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: loginCookie,
      Origin: "http://example.test"
    },
    body: "{}"
  });
  assert.equal(logoutResponse.status, 200);
  assert.match(logoutResponse.headers.get("set-cookie"), /twarMalSession=;.*Expires=Thu, 01 Jan 1970/i);

  const expiredSessionResponse = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: loginCookie }
  });
  assert.equal(expiredSessionResponse.status, 401);
});
