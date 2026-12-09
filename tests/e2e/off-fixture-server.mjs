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

/** Canned Gemini answer: two confident items and one the model is unsure about (starts unticked). */
const GEMINI_ITEMS = [
  { name: "E2E phulka", portion: "2 pieces", kcal: 180, protein_g: 6, carbs_g: 34, fat_g: 2, confidence: 0.9 },
  { name: "E2E moong dal", portion: "1 katori", kcal: 150, protein_g: 9, carbs_g: 20, fat_g: 4, confidence: 0.8 },
  { name: "E2E mystery chutney", portion: "1 tbsp", kcal: 40, protein_g: 1, carbs_g: 5, fat_g: 2, confidence: 0.2 },
];
/** Answer when the prompt carries a 60 g portion hint. */
const GEMINI_ITEMS_60G = [
  {
    name: "E2E hintgrill tikka",
    portion: "1 piece",
    kcal: 99,
    protein_g: 18.6,
    carbs_g: 0,
    fat_g: 2.2,
    confidence: 0.9,
  },
];

/**
 * Google Gemini stand-in (GEMINI_BASE_URL points here): POST /v1beta/models/<model>:generateContent with the
 * e2e key and an inline image answers the canned items as JSON text, the way the real API does.
 */
function gemini(req, res) {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    if (req.headers["x-goog-api-key"] !== "e2e-gemini-key") return send(res, 403, { error: { code: 403 } });
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return send(res, 400, { error: { code: 400 } });
    }
    const image = body?.contents?.[0]?.parts?.find((p) => p.inlineData)?.inlineData;
    if (!image?.data || !/^image\/(webp|jpeg)$/.test(image.mimeType)) return send(res, 400, { error: { code: 400 } });
    const prompt = body.contents[0].parts.map((p) => p.text ?? "").join(" ");
    // Portion hint: "The whole plate is 60 g." answers one item sized for 60 g, so the test sees the hint arrive.
    const items = prompt.includes("The whole plate is 60 g.") ? GEMINI_ITEMS_60G : GEMINI_ITEMS;
    send(res, 200, {
      candidates: [
        {
          content: { role: "model", parts: [{ text: JSON.stringify({ items }) }] },
          finishReason: "STOP",
        },
      ],
    });
  });
}

createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  if (url.pathname === "/health") return send(res, 200, { status: "ok" });
  if (req.method === "POST" && /^\/v1beta\/models\/[\w.-]+:generateContent$/.test(url.pathname))
    return gemini(req, res);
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
