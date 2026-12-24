import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compare, scan, accounts, pool } from "../src/studio.mjs";
const input = JSON.parse(
  readFileSync(new URL("../examples/demo.json", import.meta.url)),
);
const example = await scan(input);
const a = { alias: "Book1", group: "G", address: "0x" + "a".repeat(40) };
test("coverage instead of a false total", () => {
  assert.equal(example.totals.openValue.covered, 3);
  assert.equal(example.totals.openValue.knownSum, 72.9);
  assert.equal(example.rows[1].openValue, null);
  assert.equal(example.rows[1].action, "REVIEW");
});
test("group isolation", () =>
  assert.equal(example.groups[0].metrics.volume.knownSum, 19.5));
test("readiness and quiet periods", () =>
  assert.deepEqual(
    example.rows.map((x) => x.action),
    ["REDEEMABLE", "REVIEW", "ACTIVE", "QUIET"],
  ));
test("duplicate wallet", () =>
  assert.throws(() => accounts([a, { ...a, alias: "Book2" }], true)));
test("duplicate alias", () =>
  assert.throws(() => accounts([a, { ...a, alias: "book1" }], true)));
test("reject extra fields", () =>
  assert.throws(() => accounts([{ ...a, extra: 1 }], true)));
test("a single endpoint outage affects only one metric", async () => {
  const read = async (user, k) => {
    if (k === "REDEEMABLE") throw Error(user);
    return { complete: true, rows: [] };
  };
  const report = await scan({ accounts: [a] }, { live: true, read });
  assert.equal(report.rows[0].openValue, 0);
  assert.equal(report.rows[0].redeemableValue, null);
  assert.ok(!JSON.stringify(report).includes(a.address));
});
test("bounded concurrency preserves order", async () => {
  let active = 0,
    peak = 0;
  const ids = Array.from({ length: 33 }, (_, i) => i);
  assert.deepEqual(
    await pool(ids, async (i) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setImmediate(r));
      active--;
      return i;
    }),
    ids,
  );
  assert.equal(peak, 4);
});
test("unknown cannot be subtracted", () =>
  assert.equal(compare(example, example)[1].delta.openValue, null));
test("reject mixed sources", () =>
  assert.throws(() => compare(example, { ...example, source: "public" })));
test("invalid timestamp is isolated", async () => {
  const x = structuredClone(input);
  x.accounts[0].TRADE.rows[0].timestamp = null;
  assert.equal((await scan(x)).rows[0].fills, null);
});
test("only trades in the chosen window", async () => {
  const x = structuredClone(input);
  x.days = 1;
  assert.equal((await scan(x)).rows[0].volume, 4.5);
});
test("stress fixture with one timed-out source for 10 accounts", async () => {
  const list = Array.from({ length: 100 }, (_, i) => ({
    alias: "Desk" + i,
    group: "Demo",
    address: "0x" + (i + 1).toString(16).padStart(40, "0"),
  }));
  let calls = 0;
  const read = async (u, k) => {
    calls++;
    if (BigInt(u) % 10n === 0n && k === "OPEN") throw Error("timeout");
    return { complete: true, rows: [] };
  };
  const r = await scan({ accounts: list }, { live: true, read });
  assert.equal(calls, 300);
  assert.equal(r.totals.openValue.covered, 90);
  assert.equal(r.totals.volume.covered, 100);
  assert.equal(r.rows.filter((a) => a.action === "REVIEW").length, 10);
});
