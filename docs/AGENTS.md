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

# Plan tomorrow: tasks, a workout template and a planned breakfast from My Foods
curl -s -X POST "$DAYLOG/api/v1/plan_day" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"tasks":[{"title":"Write weekly report","category":"Work","planned_start":"09:30","planned_end":"11:00"}],
       "workout_template":"Push day","meals":[{"type":"breakfast","food":"Oats with milk"}]}'

# Search history and log a tracker
curl -s -X POST "$DAYLOG/api/v1/search" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"query":"headache","from":"2026-11-01"}'
curl -s -X POST "$DAYLOG/api/v1/set_tracker_value" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"tracker":"Water","value":2.5}'

# Meal photo: get a signed upload URL, then PUT the bytes (never send images in a tool call)
curl -s -X POST "$DAYLOG/api/v1/get_photo_upload_url" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"meal_id":"<meal id>","content_type":"image/jpeg"}'
curl -s -X PUT "<upload_url>" -H "Content-Type: image/jpeg" --data-binary @lunch.jpg
```

Responses are `{"ok": true, "data": …, "audit_id": …}` or `{"ok": false, "error": "…", "fieldErrors": {…}}`.

## Tools

Read: `get_day`, `list_days`, `search`, `search_foods`, `get_insights`, `list_trackers`, `suggest_meal_items`,
`export_data`. Write (needs a read & write
token): `plan_day`, `add_task`, `update_task`, `delete_task`, `start_timer`, `stop_timer`, `log_time_entry`,
`log_workout`, `update_workout`, `log_meal`, `update_meal`, `save_food`, `log_metrics`, `set_tracker_value`,
`write_reflection`, `add_note`, `get_photo_upload_url`.

- `search`: full-text search over tasks, notes, reflections, verdicts and meals, with optional date, tag, gym and
  mood filters; snippets mark matches in `**bold**`.
- `search_foods`: My Foods first, then Open Food Facts (looked up by the server), by name or barcode. Each result
  gives kcal and protein/carbs/fat in grams with a `basis`: `serving` (one serving, see `serving_desc`) or `100g`
  (per 100 g). My Foods results carry `food_id` for `log_meal`; Open Food Facts results can be logged as free
  values (totals for the amount eaten) or kept with `save_food` plus their `barcode` (a saved barcode is reused).
- `suggest_meal_items`: estimated items for an uploaded meal photo (`photo_id`), from Google Gemini's free tier
  (see `docs/SETUP-GEMINI.md`). Nothing is saved; log the items you keep with `log_meal` / `update_meal`. Fails
  with a short reason when switched off, not set up, over the 50-calls-a-day budget or timed out.
- `get_insights`: the Insights numbers for a date range (at most 731 days), including "what works" factors.
- `list_trackers` / `set_tracker_value`: custom trackers by name or id; the value type follows the tracker (number,
  true/false, 1–5, text, minutes); `null` clears it.
- `plan_day` also takes `workout_template` (name) or `workout_template_id`, or `rest_day: true`, and `meals`
  (`{"type":"breakfast","food":"Oats with milk"}`, one serving of a My Foods item each).

Conventions: dates are `YYYY-MM-DD` in the owner's time zone (Asia/Kolkata) and a day starts at 04:00, so 01:30
belongs to the previous date; times are 24-hour `HH:MM`; units kg, cm, kcal, grams, minutes.

## Limits and safety

- 60 requests per minute per token (`429` with `Retry-After`), 1 MB request body (`413`).
- Read-only tokens get `403` on write tools (an MCP tool error).
- Every write is listed in Settings → **Agent activity**: undo adds and edits within 7 days, restore agent deletes
  (soft deletes) within 30 days.
- Tokens never reach Supabase; the server looks up the hash with the service-role key, which never leaves the server.
