const bcrypt = require("bcryptjs");
const cors = require("cors");
const dotenv = require("dotenv");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoClient, ObjectId } = require("mongodb");
const path = require("node:path");
const { tripRouter } = require("./trips");

dotenv.config({ path: path.join(__dirname, ".env") });

const isProduction = process.env.NODE_ENV === "production";
const port = Number(process.env.PORT || 5001);
const mongoUri = process.env.MONGODB_URI;
const jwtSecret = process.env.JWT_SECRET;
const allowedOrigins = new Set(
  (process.env.FRONTEND_ORIGINS || (isProduction ? "" : "http://localhost:4173,http://127.0.0.1:4173"))
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
);
const sameSite = (process.env.AUTH_COOKIE_SAME_SITE || (isProduction ? "none" : "lax")).toLowerCase();
const cookieSecure = isProduction || process.env.AUTH_COOKIE_SECURE === "true";
const cookieName = "twarMalSession";
const sessionDurationMs = 12 * 60 * 60 * 1000;
const userCollectionName = "users";

if (!mongoUri) throw new Error("MONGODB_URI must be set in backend/.env.");
if (!jwtSecret || jwtSecret.trim() !== jwtSecret || Buffer.byteLength(jwtSecret) < 32) {
  throw new Error("JWT_SECRET must be set to a random value of at least 32 bytes.");
}
if (allowedOrigins.size === 0) throw new Error("Set FRONTEND_ORIGINS to the exact frontend origin(s).");
if (!["lax", "strict", "none"].includes(sameSite)) {
  throw new Error("AUTH_COOKIE_SAME_SITE must be lax, strict, or none.");
}
if (sameSite === "none" && !cookieSecure) {
  throw new Error("AUTH_COOKIE_SECURE=true is required when AUTH_COOKIE_SAME_SITE=none.");
}
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be a valid TCP port.");

function resolveDatabaseName(uri, configuredName) {
  const uriDatabaseName = new URL(uri).pathname.replace(/^\/+/, "").split("/")[0];
  const databaseName = (configuredName || decodeURIComponent(uriDatabaseName)).trim();
  if (!databaseName) {
    throw new Error("Set MONGODB_DB in backend/.env to the Atlas database for Twar Mal accounts.");
    throw new Error("Set MONGODB_DB in backend/.env to the Atlas database containing users.");
  }
  if (databaseName.includes("/") || databaseName.includes("\\") || databaseName.includes("\0")) {
    throw new Error("MONGODB_DB must be a database name, not a path.");
  }
  return databaseName;
}

const databaseName = resolveDatabaseName(mongoUri, process.env.MONGODB_DB || "");
let database;
let mongoClient;

const app = express();
const authAttempts = new Map();
const authWindowMs = 15 * 60 * 1000;
const authAttemptLimit = 20;

const cookieOptions = {
  httpOnly: true,
  secure: cookieSecure,
  sameSite,
  path: "/"
};

function getUserCollection() {
  if (!database) throw new Error("MongoDB has not connected.");
  return database.collection(userCollectionName);
}

app.disable("x-powered-by");
app.use(cors({
  origin(origin, callback) {
    callback(null, origin && allowedOrigins.has(origin) ? origin : false);
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type"]
}));
app.use("/api", (request, response, next) => {
  response.set("Cache-Control", "no-store");
  next();
});
app.use("/api/auth", express.json({ limit: "10kb" }));

function readSessionCookie(request) {
  const cookie = request.headers.cookie?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${cookieName}=`));
  if (!cookie) return null;

  try {
    return decodeURIComponent(cookie.slice(cookieName.length + 1));
  } catch {
    return null;
  }
}

function requireAllowedOrigin(request, response, next) {
  const origin = request.get("origin");
  if (origin && !allowedOrigins.has(origin)) {
    return response.status(403).json({ error: "This website is not allowed to use the account service." });
  }
  return next();
}

function limitAuthAttempts(request, response, next) {
  const now = Date.now();
  const key = request.ip || request.socket.remoteAddress || "unknown";
  let record = authAttempts.get(key);

  if (!record || record.resetAt <= now) {
    record = { count: 0, resetAt: now + authWindowMs };
    authAttempts.set(key, record);
  }

  record.count += 1;
  if (record.count > authAttemptLimit) {
    response.set("Retry-After", String(Math.ceil((record.resetAt - now) / 1000)));
    return response.status(429).json({ error: "Too many account attempts. Please try again later." });
  }

  if (authAttempts.size > 10000) {
    for (const [address, attempt] of authAttempts) {
      if (attempt.resetAt <= now) authAttempts.delete(address);
    }
    if (authAttempts.size > 10000) authAttempts.delete(authAttempts.keys().next().value);
  }
  return next();
}

function normalizeCredentials(body) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  return { name, email, password };
}

function validEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function issueSession(response, user) {
  const token = jwt.sign(
    { sub: String(user._id), version: user.sessionVersion || 0 },
    jwtSecret,
    { algorithm: "HS256", expiresIn: "12h" }
  );
  response.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionDurationMs });
}

function publicUser(user) {
  return { id: String(user._id), name: user.name, email: user.email };
}

async function requireSession(request, response, next) {
  const token = readSessionCookie(request);
  if (!token) return response.status(401).json({ error: "Please sign in to continue." });

  let payload;
  try {
    payload = jwt.verify(token, jwtSecret, { algorithms: ["HS256"] });
  } catch {
    return response.status(401).json({ error: "Your session has expired. Please sign in again." });
  }

  if (!ObjectId.isValid(payload.sub)) {
    return response.status(401).json({ error: "Your session has expired. Please sign in again." });
  }
  const user = await getUserCollection().findOne({ _id: new ObjectId(payload.sub) });
  if (!user || (user.sessionVersion || 0) !== payload.version) {
    return response.status(401).json({ error: "Your session has expired. Please sign in again." });
  }
  request.authenticatedUser = user;
  return next();
}

app.get("/health", (request, response) => response.json({ status: "ok" }));

app.use("/api/trips", requireAllowedOrigin, requireSession, express.json({ limit: "512kb" }),
  tripRouter(() => database.collection("trips")));

app.post("/api/auth/signup", requireAllowedOrigin, limitAuthAttempts, async (request, response) => {
  const { name, email, password } = normalizeCredentials(request.body || {});
  if (name.length < 2 || name.length > 80) {
    return response.status(400).json({ error: "Enter a name between 2 and 80 characters." });
  }
  if (!validEmail(email)) return response.status(400).json({ error: "Enter a valid email address." });
  if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
    return response.status(400).json({ error: "Password must be 8–72 bytes long." });
  }

  const now = new Date();
  const user = {
    name,
    email,
    passwordHash: await bcrypt.hash(password, 12),
    sessionVersion: 0,
    createdAt: now,
    updatedAt: now
  };

  try {
    const result = await getUserCollection().insertOne(user);
    user._id = result.insertedId;
  } catch (error) {
    if (error?.code === 11000) return response.status(409).json({ error: "An account with that email already exists." });
    throw error;
  }

  issueSession(response, user);
  return response.status(201).json({ user: publicUser(user) });
});

app.post("/api/auth/login", requireAllowedOrigin, limitAuthAttempts, async (request, response) => {
  const { email, password } = normalizeCredentials(request.body || {});
  if (!validEmail(email) || password.length === 0 || Buffer.byteLength(password, "utf8") > 72) {
    return response.status(401).json({ error: "Email or password is incorrect." });
  }

  const user = await getUserCollection().findOne({ email });
  if (!user || !(await bcrypt.compare(password, user.passwordHash || ""))) {
    return response.status(401).json({ error: "Email or password is incorrect." });
  }

  issueSession(response, user);
  return response.json({ user: publicUser(user) });
});

app.get("/api/auth/me", requireSession, async (request, response) => {
  return response.json({ user: publicUser(request.authenticatedUser) });
});

app.put("/api/auth/profile", requireAllowedOrigin, requireSession, async (request, response) => {
  const { name } = normalizeCredentials(request.body || {});
  if (name.length < 2 || name.length > 80) {
    return response.status(400).json({ error: "Enter a name between 2 and 80 characters." });
  }
  const user = request.authenticatedUser;
  await getUserCollection().updateOne({ _id: user._id }, { $set: { name, updatedAt: new Date() } });
  return response.json({ user: publicUser({ ...user, name }) });
});

app.put("/api/auth/password", requireAllowedOrigin, limitAuthAttempts, requireSession, async (request, response) => {
  const { currentPassword, newPassword } = request.body || {};
  if (typeof newPassword !== "string" || newPassword.length < 8 || Buffer.byteLength(newPassword) > 72) {
    return response.status(400).json({ error: "Choose a password with at least 8 characters and at most 72 bytes." });
  }
  const user = request.authenticatedUser;
  if (typeof currentPassword !== "string" || Buffer.byteLength(currentPassword) > 72
    || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
    return response.status(400).json({ error: "Current password is incorrect." });
  }
  if (currentPassword === newPassword) return response.status(400).json({ error: "Choose a different password." });
  const version = user.sessionVersion || 0;
  const passwordHash = await bcrypt.hash(newPassword, 12);
  const result = await getUserCollection().updateOne(
    { _id: user._id, passwordHash: user.passwordHash, sessionVersion: user.sessionVersion },
    { $set: { passwordHash, updatedAt: new Date() }, $inc: { sessionVersion: 1 } }
  );
  if (!result.matchedCount) return response.status(401).json({ error: "Please sign in again." });
  issueSession(response, { ...user, sessionVersion: version + 1 });
  return response.json({ user: publicUser(user) });
});

app.post("/api/auth/logout", requireAllowedOrigin, async (request, response) => {
  const token = readSessionCookie(request);
  if (token) {
    let payload;
    try {
      payload = jwt.verify(token, jwtSecret, { algorithms: ["HS256"] });
    } catch {
      payload = null;
    }
    if (payload?.sub && ObjectId.isValid(payload.sub) && Number.isInteger(payload.version)) {
      await getUserCollection().updateOne(
        { _id: new ObjectId(payload.sub), sessionVersion: payload.version },
        { $inc: { sessionVersion: 1 } }
      );
    }
  }
  response.clearCookie(cookieName, cookieOptions);
  return response.json({ message: "You have been signed out." });
});

app.use((error, request, response, next) => {
  if (response.headersSent) return next(error);
  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    return response.status(400).json({ error: "Request body must contain valid JSON." });
  }
  if (error.status === 413) return response.status(413).json({ error: "Request body is too large." });
  console.error("Account API request failed:", error.message);
  return response.status(500).json({ error: "The account service could not complete the request." });
});

async function start() {
  mongoClient = new MongoClient(mongoUri);
  await mongoClient.connect();
  database = mongoClient.db(databaseName);
  await database.command({ ping: 1 });
  await getUserCollection().createIndex({ email: 1 }, { unique: true, name: "user_login_email_unique" });
  await database.collection("trips").createIndex({ ownerId: 1, updatedAt: -1 });
  app.listen(port, "0.0.0.0", () => {
    console.log(`Twar Mal account API connected to Atlas database "${databaseName}" and listening on port ${port}.`);
  });
}

if (require.main === module) {
  start().catch(async (error) => {
    console.error("Could not start the account API:", error.message);
    await mongoClient?.close();
    process.exitCode = 1;
  });
}

module.exports = {
  app,
  normalizeCredentials,
  resolveDatabaseName,
  validEmail,
  userCollectionName,
  ObjectId,
  setDatabase(value) { database = value; }
};
