# Meal photo suggestions (Google Gemini, free tier)

Daylog can suggest meal items from a meal photo (FR-FOOD-8). The server sends the compressed photo (WebP,
≤ 1600 px, location data already removed on the phone) to Google Gemini and shows the answer as a review list;
nothing is added until you confirm. Without a key the feature simply stays hidden and logging works as before.

Photos sent to the free tier may be used by Google to improve its products. Switch the feature off any time in
**Settings → Profile and targets → Meal photo suggestions**.

## One-time setup (owner)

1. Open [Google AI Studio](https://aistudio.google.com/apikey), sign in with your Google account and choose
   **Create API key**. Keep the project on the free tier (do not enable billing).
2. Add the key to Vercel production. Run this yourself; the CLI prompts for the value, so it never lands in your
   shell history or in a chat:

   ```bash
   vercel env add GEMINI_API_KEY production
   ```

3. For local development, add a line `GEMINI_API_KEY=…` to `.env.local` (never commit it).
4. Redeploy (`vercel --prod` or push to `main`). The Settings switch turns on by default once the key exists.

## Optional settings

| Variable             | Default                                     | Purpose                                         |
| -------------------- | ------------------------------------------- | ----------------------------------------------- |
| `GEMINI_MODEL`       | `gemini-3.5-flash-lite`                     | Any Gemini model with image input on your tier. |
| `GEMINI_DAILY_LIMIT` | `50`                                        | Calls per day (Pacific calendar, like Google).  |
| `GEMINI_BASE_URL`    | `https://generativelanguage.googleapis.com` | Tests point this at a local fixture server.     |

The default model is the stable Flash-Lite listed at <https://ai.google.dev/gemini-api/docs/models>. If Google
retires it, set `GEMINI_MODEL` to the current Flash-Lite id from that page; no code change is needed.

## What happens when it can't help

No key, switched off, daily budget used, Google's quota exceeded, no answer within 10 seconds, or a photo it
can't read: the meal screen shows a one-line message and the usual My Foods / Custom item buttons. Calls are
counted in Postgres (`private.photo_ai_usage`) so the app stays inside the free tier.
