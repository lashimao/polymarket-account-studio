import { address, pages } from "./data.mjs";

// Four workers, with results ordered by input rather than network latency.
export async function pool(items, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, items.length) }, async () => {
      while (cursor < items.length) {
        const i = cursor++;
        results[i] = await fn(items[i]);
      }
    }),
  );
  return results;
}

const safeName = (x) =>
  typeof x === "string" &&
  /^[\p{L}\p{N}][\p{L}\p{N}_. -]{0,29}$/u.test(x) &&
  !/^0x/i.test(x);
export function accounts(input, live) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 100)
    throw Error("Expected 1–100 accounts");
  const names = new Set(),
    addresses = new Set();
  return input.map((a) => {
    if (!safeName(a?.alias) || !safeName(a.group))
      throw Error("Invalid alias or group");
    const id = a.alias.toLowerCase();
    if (names.has(id)) throw Error("Duplicate alias");
    names.add(id);
    if (!live) return a;
    if (Object.keys(a).some((k) => !["alias", "group", "address"].includes(k)))
      throw Error("Unexpected field in watchlist");
    const user = address(a.address);
    if (addresses.has(user)) throw Error("Duplicate address");
    addresses.add(user);
    return { alias: a.alias, group: a.group, address: user };
  });
}

const metrics = [
  "openValue",
  "redeemableValue",
  "volume",
  "fills",
  "activeDays",
];
const round = (n) => Math.round(n * 1e6) / 1e6;
const total = (values) =>
  values.every((x) => Number.isFinite(x) && x >= 0)
    ? round(values.reduce((a, x) => a + x, 0))
    : null;

function summarize({ alias, group }, responses, since, until) {
  const issues = [];
  function extract(i, label) {
    const response = responses[i];
    const page = response.status === "fulfilled" ? response.value : null;
    if (
      !page ||
      !Array.isArray(page.rows) ||
      page.rows.some((x) => !x || typeof x !== "object")
    ) {
      issues.push(label + "_UNAVAILABLE");
      return null;
    }
    if (page.complete !== true) {
      issues.push(label + "_TRUNCATED");
      return null;
    }
    return page.rows;
  }
  function position(i, label) {
    const rows = extract(i, label);
    if (!rows) return null;
    const amount = total(rows.map((r) => r.current_value));
    if (amount === null) issues.push(label + "_UNKNOWN_VALUE");
    return amount;
  }
  const openValue = position(0, "OPEN"),
    redeemableValue = position(1, "REDEEMABLE");
  const trades = extract(2, "TRADES");
  let fills = null,
    activeDays = null,
    volume = null,
    lastTrade = null;
  if (trades) {
    if (
      trades.some(
        (t) =>
          !Number.isSafeInteger(t.timestamp) ||
          t.timestamp < 0 ||
          t.timestamp > until,
      )
    ) {
      issues.push("INVALID_TIME");
    } else {
      const recent = trades.filter((t) => t.timestamp >= since);
      fills = recent.length;
      activeDays = new Set(recent.map((t) => Math.floor(t.timestamp / 86400)))
        .size;
      volume = total(recent.map((t) => t.usdc_size));
      if (trades.length)
        lastTrade = Math.max(...trades.map((t) => t.timestamp));
      if (volume === null) issues.push("UNKNOWN_VOLUME");
    }
  }
  const action = issues.length
    ? "REVIEW"
    : redeemableValue > 0
      ? "REDEEMABLE"
      : fills === 0
        ? "QUIET"
        : "ACTIVE";
  return {
    alias,
    group,
    action,
    openValue,
    redeemableValue,
    fills,
    volume,
    activeDays,
    lastTrade,
    issues,
  };
}

export function rollup(rows) {
  const values = {};
  for (const key of metrics) {
    const complete = rows.filter((r) => r[key] !== null);
    values[key] = {
      knownSum: total(complete.map((r) => r[key])),
      covered: complete.length,
      total: rows.length,
    };
  }
  return values;
}

export async function scan(input, { live = false, read = pages } = {}) {
  const list = accounts(input.accounts, live),
    until = live ? Math.floor(Date.now() / 1000) : input.asOf;
  const days = input.days ?? 30;
  if (
    !Number.isSafeInteger(until) ||
    until <= 0 ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > 365
  )
    throw Error("Invalid time window");
  const since = until - days * 86400;
  const rows = await pool(list, async (a) => {
    const results = await Promise.allSettled(
      ["OPEN", "REDEEMABLE", "TRADE"].map(async (k) =>
        live ? read(a.address, k) : a[k],
      ),
    );
    return summarize(a, results, since, until);
  });
  const groups = [...new Set(rows.map((r) => r.group))].map((group) => ({
    group,
    metrics: rollup(rows.filter((r) => r.group === group)),
  }));
  return {
    source: live ? "public" : "fixture",
    asOf: until,
    days,
    rows,
    groups,
    totals: rollup(rows),
  };
}
export function compare(before, after) {
  if (
    before.days !== after.days ||
    before.source !== after.source ||
    before.asOf > after.asOf
  )
    throw Error("Incompatible snapshots");
  const lookup = new Map(before.rows.map((r) => [r.alias, r]));
  return after.rows.map((r) => {
    if (!safeName(r.alias)) throw Error("Bad alias");
    const old = lookup.get(r.alias),
      delta = {};
    for (const key of metrics)
      delta[key] =
        Number.isFinite(old?.[key]) && Number.isFinite(r[key])
          ? round(r[key] - old[key])
          : null;
    return { alias: r.alias, added: !old, delta };
  });
}
