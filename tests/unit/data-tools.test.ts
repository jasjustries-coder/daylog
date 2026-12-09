import { strFromU8, unzipSync, zipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import {
  buildManifest,
  csvCell,
  csvFiles,
  EXPORT_VERSION,
  formatBytes,
  isPhotoChunkKey,
  photoChunkLabel,
  photoChunks,
  photoMonth,
  SCHEMA_VERSION,
  toCsv,
  usageMeter,
  zipEntryName,
} from "@/lib/data-export";
import { attachment, gzipSize } from "@/lib/data-http";
import {
  applyIdMap,
  EMPTY_EXISTING,
  IMPORT_TABLES,
  photoFolders,
  prepareImport,
  previewCounts,
  splitPhotos,
  summarise,
  tableLabel,
  totalRows,
  validateImport,
  type Row,
} from "@/lib/data-import";
import { FREE_TIER } from "@/lib/free-tier";
import { toUsage } from "@/lib/usage";

const U = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function sampleExport() {
  const tables = {
    profiles: [{ id: U, timezone: "Asia/Kolkata", day_start_hour: 4 }],
    days: [{ id: id(1), user_id: U, date: "2026-11-30", deleted_at: null }],
    categories: [{ id: id(2), user_id: U, name: "Work", deleted_at: null }],
    tasks: [
      { id: id(3), user_id: U, day_id: id(1), category_id: id(2), title: 'Say "hi", then\nleave', deleted_at: null },
      { id: id(4), user_id: U, day_id: id(1), carried_from_task_id: id(3), title: "=SUM(A1)", deleted_at: null },
    ],
    day_metrics: [{ id: id(5), user_id: U, day_id: id(1), weight_kg: 70.5 }],
    tags: [{ id: id(6), user_id: U, name: "travel" }],
    taggings: [{ id: id(7), user_id: U, tag_id: id(6), entity_type: "day", entity_id: id(1) }],
    notes: [{ id: id(8), user_id: U, entity_type: "task", entity_id: id(3), body_md: "ok" }],
    photos: [
      { id: id(9), user_id: U, storage_path: `${U}/2026/11/a.webp`, bytes: 1000, deleted_at: null },
      { id: id(10), user_id: U, storage_path: `${U}/2026/11/gone.webp`, bytes: 1000, deleted_at: null },
      {
        id: id(11),
        user_id: U,
        storage_path: `${U}/2026/10/old.webp`,
        bytes: 1000,
        deleted_at: "2026-11-01T00:00:00Z",
      },
    ],
    api_tokens: [{ id: id(12), user_id: U, name: "cli", token_prefix: "dl_abc" }],
    agent_audit_log: [],
  } satisfies Record<string, Row[]>;
  const manifest = buildManifest(U, tables, new Date("2026-12-09T10:00:00Z"));
  return { ...manifest, tables };
}

describe("export manifest", () => {
  it("carries format, export and schema versions and row counts", () => {
    const e = sampleExport();
    expect(e.format).toBe("daylog-export");
    expect(e.version).toBe(EXPORT_VERSION);
    expect(e.schema_version).toBe(SCHEMA_VERSION);
    expect(e.exported_at).toBe("2026-12-09T10:00:00.000Z");
    expect(e.counts.tasks).toBe(2);
    expect(e.counts.agent_audit_log).toBe(0);
  });
});

describe("CSV", () => {
  it("escapes quotes, commas and newlines (RFC 4180)", () => {
    expect(csvCell('Say "hi", then\nleave')).toBe('"Say ""hi"", then\nleave"');
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell("line\r\nbreak")).toBe('"line\r\nbreak"');
  });

  it("writes null as empty, numbers and booleans as text, objects as JSON", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(70.5)).toBe("70.5");
    expect(csvCell(false)).toBe("false");
    expect(csvCell([1, 2])).toBe('"[1,2]"');
    expect(csvCell({ gym: 20 })).toBe('"{""gym"":20}"');
  });

  it("neutralises spreadsheet formulas but keeps negative numbers", () => {
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("+91 98")).toBe("'+91 98");
    expect(csvCell("@me")).toBe("'@me");
    expect(csvCell("-12.5")).toBe("-12.5");
    expect(csvCell(-3)).toBe("-3");
  });

  it("builds a header from the union of keys and CRLF rows", () => {
    expect(toCsv([{ a: 1 }, { b: "x", a: 2 }])).toBe("a,b\r\n1,\r\n2,x\r\n");
    expect(toCsv([])).toBe("");
    expect(toCsv([], ["id"])).toBe("id\r\n");
  });

  it("zips one CSV per table plus the manifest", () => {
    const { tables, ...manifest } = sampleExport();
    const files = csvFiles(manifest, tables);
    expect(Object.keys(files)).toContain("manifest.json");
    expect(Object.keys(files)).toContain("tasks.csv");
    const zip = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
    const back = unzipSync(zip);
    expect(JSON.parse(strFromU8(back["manifest.json"]!)).schema_version).toBe(SCHEMA_VERSION);
    expect(strFromU8(back["tasks.csv"]!).split("\r\n")[0]).toBe(
      "id,user_id,day_id,category_id,title,deleted_at,carried_from_task_id",
    );
  });
});

describe("validateImport", () => {
  it("accepts the export and its JSON text", () => {
    const e = sampleExport();
    expect(validateImport(e).ok).toBe(true);
    expect(validateImport(JSON.stringify(e)).ok).toBe(true);
  });

  it("accepts version 1 exports (no manifest fields)", () => {
    const { tables } = sampleExport();
    const v1 = { format: "daylog-export", version: 1, exported_at: "2026-12-01T00:00:00Z", user_id: U, tables };
    const r = validateImport(v1);
    expect(r.ok && r.file.version).toBe(1);
  });

  it("refuses newer versions, other formats, bad JSON and rows without ids", () => {
    const e = sampleExport();
    const newer = validateImport({ ...e, version: EXPORT_VERSION + 1 });
    expect(newer.ok).toBe(false);
    if (!newer.ok) expect(newer.error).toMatch(/version 3/);
    expect(validateImport({ ...e, format: "other" }).ok).toBe(false);
    expect(validateImport("{not json")).toEqual({ ok: false, error: "The file is not valid JSON." });
    const badRow = validateImport({ ...e, tables: { days: [{ id: "nope" }] } });
    expect(badRow.ok).toBe(false);
    if (!badRow.ok) expect(badRow.error).toContain("tables.days.0.id");
    expect(validateImport({ ...e, tables: undefined }).ok).toBe(false);
  });
});

describe("preview", () => {
  it("counts restorable tables in restore order and lists the rest as not restored", () => {
    const r = validateImport(sampleExport());
    if (!r.ok) throw new Error(r.error);
    const preview = previewCounts(r.file);
    expect(preview[0]).toEqual({ table: "profiles", rows: 1, restored: true });
    expect(preview.find((p) => p.table === "api_tokens")).toEqual({ table: "api_tokens", rows: 1, restored: false });
    expect(preview.some((p) => p.table === "agent_audit_log")).toBe(false);
    expect(totalRows(preview)).toBe(12);
    const order = preview.filter((p) => p.restored).map((p) => IMPORT_TABLES.indexOf(p.table as never));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});

describe("prepareImport (export → import round trip)", () => {
  it("keeps ids and references when nothing collides; profile only in Replace", () => {
    const r = validateImport(JSON.parse(JSON.stringify(sampleExport())));
    if (!r.ok) throw new Error(r.error);
    const merge = prepareImport(r.file, EMPTY_EXISTING, "merge");
    expect(merge.remapped).toBe(0);
    expect(merge.tables.profiles).toBeUndefined();
    expect(merge.tables.api_tokens).toBeUndefined();
    expect(merge.tables.tasks).toEqual(sampleExport().tables.tasks);
    expect(prepareImport(r.file, EMPTY_EXISTING, "replace").tables.profiles).toHaveLength(1);
  });

  it("points colliding unique keys at existing rows and rewrites every reference", () => {
    const r = validateImport(sampleExport());
    if (!r.ok) throw new Error(r.error);
    const existing = {
      ...EMPTY_EXISTING,
      days: [{ id: id(101), date: "2026-11-30" }],
      tags: [{ id: id(106), name: "travel" }],
      categories: [{ id: id(102), name: "Work", deleted_at: null }],
      day_metrics: [{ id: id(105), day_id: id(101) }],
      taggings: [{ id: id(107), tag_id: id(106), entity_type: "day", entity_id: id(101) }],
    };
    const { tables, remapped } = prepareImport(r.file, existing, "merge");
    expect(remapped).toBe(5);
    expect(tables.days![0]!.id).toBe(id(101));
    expect(tables.tasks!.every((t) => t.day_id === id(101))).toBe(true);
    expect(tables.tasks![0]!.category_id).toBe(id(102));
    expect(tables.tasks![1]!.carried_from_task_id).toBe(id(3));
    expect(tables.day_metrics![0]!.id).toBe(id(105));
    expect(tables.taggings![0]).toMatchObject({ id: id(107), tag_id: id(106), entity_id: id(101) });
    expect(tables.notes![0]!.entity_id).toBe(id(3));
    expect(tables.photos![0]!.user_id).toBe(U);
  });

  it("matches library names only between live rows", () => {
    const r = validateImport(sampleExport());
    if (!r.ok) throw new Error(r.error);
    const existing = { ...EMPTY_EXISTING, categories: [{ id: id(102), name: "Work", deleted_at: "2026-01-01" }] };
    expect(prepareImport(r.file, existing, "merge").tables.categories![0]!.id).toBe(id(2));
  });

  it("applyIdMap leaves user_id and unrelated values alone", () => {
    const rows = { x: [{ id: id(1), user_id: id(1), note: id(1), day_id: id(1) }] };
    const out = applyIdMap(rows, new Map([[id(1), id(2)]]));
    expect(out.x![0]).toEqual({ id: id(2), user_id: id(1), note: id(1), day_id: id(2) });
    expect(applyIdMap(rows, new Map())).toBe(rows);
  });
});

describe("photos on import", () => {
  it("keeps rows whose file exists and reports live rows without one", () => {
    const photos = sampleExport().tables.photos;
    expect(photoFolders(photos)).toEqual([`${U}/2026/10`, `${U}/2026/11`]);
    const { keep, missing } = splitPhotos(photos, new Set([`${U}/2026/11/a.webp`]));
    expect(keep.map((p) => p.id)).toEqual([id(9)]);
    expect(missing).toEqual([`${U}/2026/11/gone.webp`]);
  });

  it("summarises table results", () => {
    const s = summarise(
      "merge",
      {
        days: { total: 2, inserted: 1, updated: 0, skipped: 1 },
        tasks: { total: 3, inserted: 3, updated: 0, skipped: 0 },
      },
      4,
      ["x"],
      ["api_tokens"],
    );
    expect(s).toMatchObject({ inserted: 4, updated: 0, skipped: 1, rescored: 4, photosMissing: ["x"] });
    expect(tableLabel("workout_sets")).toBe("Workout sets");
  });
});

describe("photo zips", () => {
  const row = (n: number, path: string, bytes: number) => ({
    id: id(n),
    storage_path: path,
    bytes,
    created_at: "2026-11-05T00:00:00Z",
  });

  it("groups by month from the path, newest first, and splits big months", () => {
    const rows = [
      row(1, `${U}/2026/11/a.webp`, 60),
      row(2, `${U}/2026/11/b.webp`, 60),
      row(3, `${U}/2026/11/c.webp`, 60),
      row(4, `${U}/2026/10/d.webp`, 10),
      row(5, "odd-path.webp", 5),
    ];
    const chunks = photoChunks(rows, 100);
    expect(chunks.map((c) => c.key)).toEqual(["2026-11-p1", "2026-11-p2", "2026-11-p3", "2026-10"]);
    expect(chunks[3]).toMatchObject({ month: "2026-10", count: 1, bytes: 10, parts: 1 });
    expect(photoMonth(rows[4]!)).toBe("2026-11");
    expect(photoChunkLabel({ month: "2026-11", part: 1, parts: 1, bytes: 34 * 1024 * 1024 })).toBe(
      "Photos Nov 2026 (34 MB)",
    );
    expect(photoChunkLabel(chunks[1]!)).toBe("Photos Nov 2026, part 2 of 3 (60 B)");
    expect(zipEntryName(`${U}/2026/11/a.webp`)).toBe("2026/11/a.webp");
    expect(isPhotoChunkKey("2026-11")).toBe(true);
    expect(isPhotoChunkKey("2026-11-p2")).toBe(true);
    expect(isPhotoChunkKey("../etc")).toBe(false);
  });
});

describe("usage", () => {
  it("formats bytes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(812)).toBe("812 B");
    expect(formatBytes(3.4 * 1024 * 1024)).toBe("3.4 MB");
    expect(formatBytes(500 * 1024 * 1024)).toBe("500 MB");
    expect(formatBytes(1024 ** 3)).toBe("1.0 GB");
  });

  it("warns at 80% and caps the bar at 100%", () => {
    expect(usageMeter(79, 100)).toMatchObject({ percent: 79, warn: false });
    expect(usageMeter(80, 100)).toMatchObject({ percent: 80, warn: true });
    expect(usageMeter(150, 100).percent).toBe(100);
    expect(usageMeter(5, 0)).toMatchObject({ ratio: 0, warn: false });
  });

  it("maps usage_stats numbers against the free-tier limits", () => {
    const u = toUsage({
      db_bytes: 450 * 1024 * 1024,
      storage_user_bytes: 10,
      storage_user_objects: 2,
      storage_bucket_bytes: 20,
      tables: [
        { table: "tasks", rows: 5, bytes: 100 },
        { table: "days", rows: 50, bytes: 10 },
      ],
    });
    expect(u.database.limit).toBe(FREE_TIER.databaseBytes);
    expect(u.storage.limit).toBe(FREE_TIER.storageBytes);
    expect(u.database.warn).toBe(true);
    expect(u.warn).toBe(true);
    expect(u.tables[0]!.table).toBe("days");
  });
});

describe("data routes", () => {
  it("reads the gzip trailer size and quotes file names", () => {
    expect(gzipSize(new Uint8Array([1, 2, 3]))).toBeNull();
    const fake = new Uint8Array(24);
    fake[0] = 0x1f;
    fake[1] = 0x8b;
    fake.set([0x00, 0x00, 0x90, 0x01], 20);
    expect(gzipSize(fake)).toBe(0x01900000);
    expect(attachment('daylog "x".json')).toBe('attachment; filename="daylog__x_.json"');
  });
});
