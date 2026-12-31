# Free Cloudflare Worker Proxy for Gemini Vision OCR

Cloudflare Workers Free Plan includes **100,000 requests/day** (and waiting on Gemini's network response doesn't count against the 10ms CPU limit), so this costs **$0/month** for family use.

## Option 1: Deploy in the Browser (2 minutes, no CLI needed)

1. Log in to [dash.cloudflare.com](https://dash.cloudflare.com/) (free account, no credit card needed).
2. Go to **Workers & Pages** → **Create** → **Create Worker** → name it `chess-scoresheet-proxy` → **Deploy**.
3. Click **Edit code**, paste the entire contents of [`worker.js`](worker.js), and click **Deploy**.
4. Go to your Worker's **Settings** → **Variables and Secrets**:
   - Add Secret `GEMINI_API_KEY` = your Google AI Studio key.
   - *(Recommended)* Add Secret `APP_PIN` = a short family passcode (e.g. `knight2026`) so only your devices can call your Worker.
   - *(Optional)* Add Variable `ALLOWED_ORIGINS` = `https://info.dqyi.org,http://info.dqyi.org,https://dqyi11.github.io`
5. Copy your Worker URL (e.g. `https://chess-scoresheet-proxy.<your-subdomain>.workers.dev`).
6. Open the Chess Scoresheet app on your iPad → **⚙ Settings** → select **Cloudflare Worker Proxy**, paste your Worker URL + Family Passcode, and save!

## Option 2: Deploy via Wrangler CLI

```bash
cd cloudflare-worker
npx wrangler login
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put APP_PIN
npx wrangler deploy
```
