#!/usr/bin/env node
// Storage backup and restore helper for the private `photos` bucket (no dependencies, Node 20+).
//
//   node scripts/backup/storage.mjs manifest <out.json>
//       JSON list of every object: name, size, mimetype, updated_at.
//   node scripts/backup/storage.mjs download <dir> [--since <ISO time>] [--max-bytes <n>] [--report <file>]
//       Downloads objects updated after --since into <dir>/<object name>; skips objects over --max-bytes.
//   node scripts/backup/storage.mjs upload <dir> [--manifest <storage-manifest.json>]
//       Uploads every file under <dir>/<user_id>/... back into the bucket (upsert). Top-level files in
//       <dir> (last_run.txt, manifest.json) are ignored. With --manifest, only the objects listed there
//       are uploaded, and any listed object without a file is reported and fails the run.
//
// Env: SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY, optional STORAGE_BUCKET.
// The key is sent only in request headers and never printed.

import { appendFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const BUCKET = process.env.STORAGE_BUCKET || "photos";
const BASE = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

function fail(message) {
  console.error(`storage.mjs: ${message}`);
  process.exit(1);
}

if (!BASE) fail("SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) is not set");
if (!KEY) fail("SUPABASE_SERVICE_ROLE_KEY is not set");

// New-style secret keys (sb_secret_...) go in `apikey` only; legacy JWT keys also need a Bearer header.
const authHeaders = { apikey: KEY, ...(KEY.startsWith("eyJ") ? { Authorization: `Bearer ${KEY}` } : {}) };

async function api(urlPath, init = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${BASE}/storage/v1${urlPath}`, {
      ...init,
      headers: { ...authHeaders, ...(init.headers || {}) },
    });
    if (res.ok) return res;
    if (attempt >= 3 || (res.status < 500 && res.status !== 429)) {
      const body = (await res.text()).slice(0, 300);
      throw new Error(`${init.method || "GET"} ${urlPath} → ${res.status} ${body}`);
    }
    await new Promise((r) => setTimeout(r, attempt * 2000));
  }
}

const encodePath = (name) => name.split("/").map(encodeURIComponent).join("/");

/** Every object in the bucket, walking folders (ids are null for folders). */
async function listAll(prefix = "") {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const res = await api(`/object/list/${BUCKET}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: "name", order: "asc" } }),
    });
    const items = await res.json();
    for (const item of items) {
      const name = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null || item.id === undefined) {
        out.push(...(await listAll(name)));
      } else {
        out.push({
          name,
          size: Number(item.metadata?.size ?? 0),
          mimetype: item.metadata?.mimetype ?? null,
          updated_at: item.updated_at ?? item.created_at ?? null,
        });
      }
    }
    if (items.length < 1000) break;
  }
  return out;
}

function arg(args, flag, fallback) {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
}

async function manifest([out]) {
  if (!out) fail("usage: manifest <out.json>");
  const objects = await listAll();
  const total = objects.reduce((s, o) => s + o.size, 0);
  await writeFile(
    out,
    JSON.stringify(
      { bucket: BUCKET, generated_at: new Date().toISOString(), count: objects.length, total_bytes: total, objects },
      null,
      2,
    ) + "\n",
  );
  console.log(`manifest: ${objects.length} objects, ${total} bytes`);
}

async function download([dir, ...rest]) {
  if (!dir) fail("usage: download <dir> [--since ISO] [--max-bytes n] [--report file]");
  const since = new Date(arg(rest, "--since", "1970-01-01T00:00:00Z"));
  if (Number.isNaN(since.getTime())) fail("--since is not a valid date");
  const maxBytes = Number(arg(rest, "--max-bytes", String(50 * 1024 * 1024)));
  const report = arg(rest, "--report", null);

  const objects = await listAll();
  const changed = objects.filter((o) => o.updated_at && new Date(o.updated_at) > since);
  const skipped = [];
  let downloaded = 0;
  let bytes = 0;
  for (const o of changed) {
    if (o.size > maxBytes) {
      skipped.push({ name: o.name, size: o.size });
      continue;
    }
    const target = path.join(dir, ...o.name.split("/"));
    if (!path.resolve(target).startsWith(path.resolve(dir) + path.sep)) fail(`unsafe object name: ${o.name}`);
    const res = await api(`/object/${BUCKET}/${encodePath(o.name)}`);
    const buf = Buffer.from(await res.arrayBuffer());
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, buf);
    downloaded++;
    bytes += buf.length;
  }
  const summary = {
    since: since.toISOString(),
    total_objects: objects.length,
    changed: changed.length,
    downloaded,
    bytes,
    skipped,
  };
  if (report) await writeFile(report, JSON.stringify(summary, null, 2) + "\n");
  // In GitHub Actions: warn about skipped files and add a line to the job summary.
  for (const s of skipped) console.log(`::warning::Skipped ${s.name}: ${s.size} bytes is over ${maxBytes} bytes`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = [
      "### Photo backup",
      "",
      `Since ${summary.since}: ${downloaded} of ${changed.length} changed photos (${bytes} bytes); ${objects.length} in the bucket.`,
      ...skipped.map((s) => `- Skipped (too big): ${s.name} (${s.size} bytes)`),
    ];
    await appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
  }
  console.log(
    `download: ${downloaded} of ${changed.length} changed objects (${bytes} bytes); ${skipped.length} skipped over ${maxBytes} bytes`,
  );
}

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

const MIME = { ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png" };

async function upload([dir, ...rest]) {
  if (!dir) fail("usage: upload <dir> [--manifest <storage-manifest.json>]");
  // With --manifest, upload only the objects that existed at that backup (skips photos deleted since).
  const manifestPath = arg(rest, "--manifest", null);
  const only = manifestPath
    ? new Set(JSON.parse(await readFile(manifestPath, "utf8")).objects.map((o) => o.name))
    : null;
  let count = 0;
  const missing = only ? new Set(only) : new Set();
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue; // top-level files are backup metadata
    for (const file of await walk(path.join(dir, entry.name))) {
      const name = path.relative(dir, file).split(path.sep).join("/");
      if (only && !only.has(name)) continue;
      missing.delete(name);
      const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
      await api(`/object/${BUCKET}/${encodePath(name)}`, {
        method: "POST",
        headers: { "Content-Type": type, "x-upsert": "true", "Cache-Control": "max-age=3600" },
        body: await readFile(file),
      });
      count++;
    }
  }
  console.log(`upload: ${count} objects into bucket ${BUCKET}`);
  if (missing.size) {
    console.error(`upload: ${missing.size} objects in the manifest have no file in ${dir}:`);
    for (const name of missing) console.error(`  ${name}`);
    process.exit(1);
  }
}

const [cmd, ...args] = process.argv.slice(2);
const commands = { manifest, download, upload };
if (!commands[cmd]) fail("usage: storage.mjs manifest|download|upload ...");
commands[cmd](args).catch((err) => fail(err.message));
