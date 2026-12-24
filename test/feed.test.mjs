import { test } from "node:test";
import assert from "node:assert/strict";
import { pages, address } from "../src/data.mjs";
const user = "0x" + "a".repeat(40);
const page = (cursor = null) => ({
  data: [{ proxy_wallet: user, type: "TRADE" }],
  pagination: { next_cursor: cursor },
});
test("cursor stays opaque and type survives pagination", async () => {
  let calls = 0;
  const get = async (u) => {
    assert.equal(u.hostname, "data-api.polymarket.com");
    assert.equal(u.searchParams.get("type"), "TRADE");
    if (calls++ === 0) return page("+/?=");
    assert.equal(u.searchParams.get("cursor"), "+/?=");
    return page();
  };
  const result = await pages(user, "TRADE", { get });
  assert.equal(result.rows.length, 2);
  assert.equal(result.complete, true);
});
test("detect looping cursor", () =>
  assert.rejects(
    pages(user, "TRADE", { get: async () => page("repeat") }),
    /cursor/,
  ));
test("distinguish partial pages", async () =>
  assert.equal(
    (await pages(user, "TRADE", { cap: 1, get: async () => page("more") }))
      .complete,
    false,
  ));
test("never blend accounts", () =>
  assert.rejects(
    pages("0x" + "b".repeat(40), "TRADE", { get: async () => page() }),
    /Unexpected/,
  ));
test("missing pagination is not an empty book", () =>
  assert.rejects(
    pages(user, "TRADE", { get: async () => ({ data: [] }) }),
    /Invalid/,
  ));
test("reject malformed address", () =>
  assert.throws(() => address("not-an-address")));
test("wrong lifecycle", () =>
  assert.rejects(
    pages(user, "OPEN", { get: async () => page() }),
    /Unexpected/,
  ));
test("OPEN may include a redeemable row. Do not count it in both reports.", async () => {
  const row = {
    proxy_wallet: user,
    token_id: "fixture",
    status: "REDEEMABLE",
    redeemable: true,
  };
  const get = async () => ({ ...page(), data: [row] });
  assert.deepEqual((await pages(user, "OPEN", { get })).rows, []);
  assert.equal((await pages(user, "REDEEMABLE", { get })).rows.length, 1);
});
test("reject a duplicate within a position feed", async () => {
  const row = {
    proxy_wallet: user,
    token_id: "one",
    status: "OPEN",
    redeemable: false,
  };
  const get = async () => ({ ...page(), data: [row, row] });
  await assert.rejects(pages(user, "OPEN", { get }), /Duplicate/);
});
