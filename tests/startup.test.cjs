const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const { startServer } = require("../dist/server.js");

test("application starts without database work and shuts down its client", async () => {
  const calls = { queries: 0, disconnects: 0 };
  const database = {
    $queryRaw: async () => {
      calls.queries += 1;
      return [];
    },
    $disconnect: async () => {
      calls.disconnects += 1;
    },
  };
  const running = startServer({ port: 0, allowedOrigins: [] }, database, "127.0.0.1");
  await once(running.server, "listening");

  assert.equal(running.server.address().address, "127.0.0.1");
  assert.equal(calls.queries, 0);
  assert.equal(calls.disconnects, 0);

  await running.shutdown();
  assert.equal(calls.queries, 0);
  assert.equal(calls.disconnects, 1);
});
