// Local stand-in for the Open Food Facts API, used by e2e runs (OFF_BASE_URL points here).
// Serves the unit-test fixtures with names and barcodes derived from the query, so parallel runs never collide:
//   GET /cgi/search.pl?search_terms=<q>&json=1   → tests/fixtures/openfoodfacts/search.json, names prefixed "<q> "
//   GET /api/v2/product/<code>.json              → product.json renamed "Bar <code>" (404 for codes starting 0000)
// A query containing "offline" answers 503 so the error path can be checked.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, "..", "fixtures", "openfoodfacts");
const search = JSON.parse(readFileSync(join(fixtures, "search.json"), "utf8"));
const product = JSON.parse(readFileSync(join(fixtures, "product.json"), "utf8"));
const port = Number(process.env.OFF_FIXTURE_PORT ?? 4100);

/** 13 digits derived from a string, starting with 2 (in-store range, never a real product). */
function codeFor(text, index) {
  let h = 0;
  for (const c of `${text}#${index}`) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `2${String(h).padStart(12, "0").slice(-12)}`;
}

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  if (url.pathname === "/health") return send(res, 200, { status: "ok" });
  if (req.headers["user-agent"] !== "Daylog/1.0 (personal app)") return send(res, 400, { error: "user agent" });

  if (url.pathname === "/cgi/search.pl") {
    const q = (url.searchParams.get("search_terms") ?? "").trim();
    if (q.includes("offline")) return send(res, 503, { error: "unavailable" });
    if (q.includes("nothing")) return send(res, 200, { ...search, count: 0, products: [] });
    const products = search.products.map((p, i) => ({
      ...p,
      code: codeFor(q, i),
      ...(p.product_name ? { product_name: `${q} ${p.product_name}` } : {}),
    }));
    return send(res, 200, { ...search, products });
  }

  const match = /^\/api\/v2\/product\/(\d+)\.json$/.exec(url.pathname);
  if (match) {
    const code = match[1];
    if (code.startsWith("0000")) return send(res, 404, { code, status: 0, status_verbose: "product not found" });
    return send(res, 200, {
      ...product,
      code,
      product: { ...product.product, code, product_name: `Bar ${code}` },
    });
  }
  return send(res, 404, { error: "not found" });
}).listen(port, "127.0.0.1");
