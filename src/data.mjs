// Fixed public hosts. No account identifiers in errors, logs or return metadata.
export function address(value) {
  if (typeof value !== "string" || !/^0x[a-f0-9]{40}$/i.test(value))
    throw Error("Expected a public wallet address");
  return value.toLowerCase();
}
export async function read(url) {
  const target = new URL(url);
  if (
    ![
      "https://clob.polymarket.com",
      "https://data-api.polymarket.com",
    ].includes(target.origin) ||
    target.username ||
    target.password
  )
    throw Error("Unexpected origin");

  for (let attempt = 0; attempt < 3; attempt++) {
    let response;
    try {
      response = await fetch(url, {
        signal: AbortSignal.timeout(9000),
        redirect: "error",
      });
    } catch {}
    if (response?.ok) {
      const parts = [];
      let size = 0;
      for await (const part of response.body) {
        size += part.length;
        if (size > 4194304) throw Error("Response too large");
        parts.push(part);
      }
      try {
        return JSON.parse(Buffer.concat(parts).toString("utf8"));
      } catch {
        throw Error("Bad JSON");
      }
    }
    if (response && response.status !== 429 && response.status < 500)
      throw Error("HTTP " + response.status);
    if (attempt < 2)
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
  }
  throw Error("Public endpoint unavailable");
}
export async function pages(user, kind, { get = read, cap = 10 } = {}) {
  user = address(user);
  if (
    !["TRADE", "OPEN", "REDEEMABLE"].includes(kind) ||
    !Number.isInteger(cap) ||
    cap < 1 ||
    cap > 100
  )
    throw Error("Bad query");
  const trades = kind === "TRADE",
    rows = [],
    seen = new Set(),
    assets = new Set();
  let cursor;
  for (let i = 0; i < cap; i++) {
    const url = new URL(
      "https://data-api.polymarket.com/v2/" +
        (trades ? "activity" : "positions"),
    );
    url.search = new URLSearchParams({
      user,
      limit: 100,
      [trades ? "type" : "status"]: kind,
    });
    if (cursor) url.searchParams.set("cursor", cursor);
    const page = await get(url);
    if (
      !Array.isArray(page?.data) ||
      !page.pagination ||
      !Object.hasOwn(page.pagination, "next_cursor")
    )
      throw Error("Invalid page");
    for (const row of page.data) {
      if (!row || address(row.proxy_wallet) !== user)
        throw Error("Unexpected wallet");
      if (trades) {
        if (row.type !== "TRADE") throw Error("Unexpected event");
      } else {
        // OPEN can include redeemable inventory. Partition by the returned
        // lifecycle, otherwise a settled position can appear twice.
        if (
          !["OPEN", "MERGEABLE", "REDEEMABLE", "REDEEMABLE_LOST"].includes(
            row.status,
          ) ||
          typeof row.redeemable !== "boolean" ||
          !row.token_id
        )
          throw Error("Unexpected row");
        const settled = row.redeemable || row.status.startsWith("REDEEMABLE");
        if (kind === "OPEN" && settled) continue;
        if (kind === "REDEEMABLE" && !settled)
          throw Error("Unexpected position");
        if (assets.has(row.token_id)) throw Error("Duplicate position");
        assets.add(row.token_id);
      }
      rows.push(row);
    }
    cursor = page.pagination.next_cursor;
    if (cursor === null && !page.pagination.has_more)
      return { rows, complete: true };
    if (typeof cursor !== "string" || !cursor || seen.has(cursor))
      throw Error("Invalid or repeated cursor");
    seen.add(cursor);
  }
  return { rows, complete: false };
}
