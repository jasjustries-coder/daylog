# Connecting agents to Daylog

Daylog exposes the same tools two ways: an MCP server at `/api/mcp` (Claude Code, Claude Desktop and other MCP
clients) and a REST API at `/api/v1/<tool>` (scripts, phone shortcuts, agents without MCP). Both call the same
service layer as the app, so day rollover, validation and score recalculation always apply.

## 1. Create a token

More (Settings) → **Agent access** → **New token**. Pick a name, **Read only** or **Read & write**, and an optional
expiry. The token (`dl_…`) is shown once; Daylog stores only its SHA-256 hash. Revoke it on the same screen at any
time; it stops working on the next request.

## 2. Claude Code (MCP)

```sh
claude mcp add --transport http daylog https://daylog-livid-three.vercel.app/api/mcp --header "Authorization: Bearer <token>"
```

Then ask things like "log my lunch: dal and rice, about 550 kcal", "plan tomorrow" or "what did I do on Monday?".

## 3. REST

Every tool is `POST /api/v1/<tool_name>` with the tool's JSON input. The OpenAPI 3.1 spec is public at
`/api/v1/openapi.json`.

```sh
export DAYLOG=https://daylog-livid-three.vercel.app
export TOKEN=dl_...   # from Settings → Agent access

# Today, everything logged
curl -s -X POST "$DAYLOG/api/v1/get_day" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{}'

# Log a meal (kcal and grams are totals for what was eaten)
curl -s -X POST "$DAYLOG/api/v1/log_meal" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"type":"lunch","time":"13:15","items":[{"name":"Dal and rice","kcal":550,"protein_g":18}]}'

# Plan tomorrow
curl -s -X POST "$DAYLOG/api/v1/plan_day" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"tasks":[{"title":"Write weekly report","category":"Work","planned_start":"09:30","planned_end":"11:00"}]}'

# Meal photo: get a signed upload URL, then PUT the bytes (never send images in a tool call)
curl -s -X POST "$DAYLOG/api/v1/get_photo_upload_url" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"meal_id":"<meal id>","content_type":"image/jpeg"}'
curl -s -X PUT "<upload_url>" -H "Content-Type: image/jpeg" --data-binary @lunch.jpg
```

Responses are `{"ok": true, "data": …, "audit_id": …}` or `{"ok": false, "error": "…", "fieldErrors": {…}}`.

## Tools

Read: `get_day`, `list_days`, `export_data`. Write (needs a read & write token): `plan_day`, `add_task`,
`update_task`, `delete_task`, `start_timer`, `stop_timer`, `log_time_entry`, `log_workout`, `update_workout`,
`log_meal`, `update_meal`, `save_food`, `log_metrics`, `write_reflection`, `add_note`, `get_photo_upload_url`.
Coming later: `search`, `get_insights`, `search_foods`, `set_tracker_value`.

Conventions: dates are `YYYY-MM-DD` in the owner's time zone (Asia/Kolkata) and a day starts at 04:00, so 01:30
belongs to the previous date; times are 24-hour `HH:MM`; units kg, cm, kcal, grams, minutes.

## Limits and safety

- 60 requests per minute per token (`429` with `Retry-After`), 1 MB request body (`413`).
- Read-only tokens get `403` on write tools (an MCP tool error).
- Every write is listed in Settings → **Agent activity**: undo adds and edits within 7 days, restore agent deletes
  (soft deletes) within 30 days.
- Tokens never reach Supabase; the server looks up the hash with the service-role key, which never leaves the server.
