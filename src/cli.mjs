import { readFile } from "node:fs/promises";
import { scan, compare } from "./studio.mjs";
const json = async (p) => JSON.parse(await readFile(p, "utf8"));
async function main([command, a, b]) {
  switch (command) {
    case "demo":
      return scan(
        await json(new URL("../examples/demo.json", import.meta.url)),
      );
    case "file":
      return scan(await json(a));
    case "scan":
      return scan(await json(a), { live: true });
    case "diff":
      return compare(await json(a), await json(b));
    default:
      throw Error(
        "Usage: node src/cli.mjs demo | file PATH | scan WATCHLIST | diff OLD NEW",
      );
  }
}
try {
  const result = await main(process.argv.slice(2));
  console.log(JSON.stringify(result, null, 2));
  if (result.rows?.some((r) => r.issues.length))
    process.stderr.write(
      "Partial results. Check issues before using totals.\n",
    );
} catch (e) {
  console.error(
    e.constructor === Error && !e.code
      ? e.message
      : "Invalid input or unreadable file",
  );
  process.exitCode = 1;
}
