const assert = require("node:assert/strict");
const { once } = require("node:events");

process.env.NODE_ENV = "test";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/twar-mal-test";
process.env.MONGODB_DB = "twar-mal-test";
process.env.JWT_SECRET = "unit-test-secret-that-is-long-enough-123456";
process.env.FRONTEND_ORIGINS = "http://example.test,http://127.0.0.1:4173";
process.env.AUTH_COOKIE_SECURE = "false";
process.env.AUTH_COOKIE_SAME_SITE = "lax";

const { app, ObjectId, setDatabase } = require("../backend/server.js");

// Only replace MongoDB storage. Exercise the actual Express middleware, auth,
// query filters, request validation and cookie handling in both test suites.
function memoryCollection() {
  const rows = [];
  function matches(row, query) {
    return Object.entries(query).every(([key, value]) => value instanceof ObjectId
      ? value.equals(row[key]) : value === row[key]);
  }
  return {
    async insertOne(record) {
      if (record.email && rows.some(row => row.email === record.email)) {
        throw Object.assign(new Error("Duplicate email"), { code: 11000 });
      }
      const insertedId = new ObjectId();
      rows.push({ ...record, _id: insertedId });
      return { insertedId };
    },
    async findOne(query) {
      const row = rows.find(item => matches(item, query));
      return row ? { ...row } : null;
    },
    find(query) {
      return {
        sort(order) {
          assert.deepEqual(order, { updatedAt: -1 });
          return { toArray: async () => rows.filter(row => matches(row, query)).sort((a, b) => b.updatedAt - a.updatedAt) };
        }
      };
    },
    async updateOne(query, update) {
      const row = rows.find(item => matches(item, query));
      if (!row) return { matchedCount: 0, modifiedCount: 0 };
      Object.assign(row, update.$set);
      for (const [field, amount] of Object.entries(update.$inc || {})) row[field] = (row[field] || 0) + amount;
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async deleteOne(query) {
      const index = rows.findIndex(item => matches(item, query));
      if (index >= 0) rows.splice(index, 1);
      return { deletedCount: index >= 0 ? 1 : 0 };
    }
  };
}

async function startTestApi() {
  const collections = { users: memoryCollection(), trips: memoryCollection() };
  setDatabase({ collection(name) {
    assert.ok(Object.hasOwn(collections, name), "Unexpected collection: " + name);
    return collections[name];
  } });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    origin: "http://127.0.0.1:" + server.address().port,
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  };
}

module.exports = { startTestApi };
