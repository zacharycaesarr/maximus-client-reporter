# Maximus Client Ads / SEO Reporter

A free tool that turns raw Google Ads / Meta Ads CSV exports into client-ready
email and text-message reports — written in your voice.

Everything runs **inside the browser**. No server, no subscriptions, no data
ever leaves your computer. Total cost: **$0, forever.**

---

## How to use it (30 seconds)

1. **Export a CSV** from Google Ads or Meta Ads Manager
   - *Google Ads:* open your campaign → set the date range to at least double
     the period you want to report on (e.g. pick "Last 60 days" if you want a
     30-day report) → click the download icon → **CSV**. Including a "Day"
     column (segment by Day) gives you the best results, because that's what
     lets the tool say "up 33% vs last week."
   - *Meta:* Ads Manager → Reports → Export table data → **CSV**. Break down
     by Day for the same reason.
2. **Open `index.html`** (double-click it — it opens in your browser).
3. Upload the CSV, pick the platform, date range, and Email vs Text.
4. Type the client's first name, optionally list what you're working on next.
5. Hit **Generate My Report** → read it → tweak any sentence right in the box
   → hit **Copy** → paste into Gmail or your Messages app. Done.

Don't love a sentence? Hit **"Reword it"** and the tool re-writes the report
with different phrasing using the same numbers.

---

## How the "brain" works (plain English)

1. **Reading:** It opens your CSV and skips the junk title rows Google puts at
   the top, finding the real column headers automatically.
2. **Understanding:** It figures out which column is spend, clicks,
   impressions, leads, and dates — even though Google and Meta name them
   differently ("Cost" vs "Amount spent (USD)").
3. **Math:** It totals your chosen period (7/14/30 days, counting back from
   the newest date in the file), **and** the period right before it, so it can
   honestly say things like "lead cost dropped 44% vs last week." It
   calculates spend, clicks, impressions, leads, CTR, cost-per-click, and
   cost-per-lead.
4. **Writing:** It turns those numbers into sentences using phrasing patterns
   pulled from your real client emails and texts — the "patch notes" style,
   the honest "leads are at 0, here's what I'm doing about it" lines, the
   dash-bullet breakdowns, the sign-offs. The Tone Settings panel lets you
   adjust greetings/sign-offs without touching code.

It never makes up numbers. Every stat in the report comes straight from your
CSV. If the file has no daily dates, it says so and reports totals instead of
comparisons.

---

## Put it online for free (so you can use it from your phone)

### Option A — GitHub Pages (recommended, ~5 minutes)

1. Create a free account at github.com if you don't have one.
2. Click the **+** (top right) → **New repository** → name it
   `maximus-client-reporter` → keep it Public → Create.
3. On the new repo page click **uploading an existing file**, drag in
   `index.html`, `styles.css`, `app.js`, and this `README.md`, then click
   **Commit changes**.
4. Go to **Settings → Pages** (left sidebar) → under "Branch" choose
   `main` and `/ (root)` → **Save**.
5. Wait ~1 minute. Your tool is now live at
   `https://YOUR-USERNAME.github.io/maximus-client-reporter/`
   — bookmark it on your phone's home screen.

To update it later: repeat step 3 (upload the changed files over the old ones).

### Option B — Vercel

1. Free account at vercel.com → **Add New → Project**.
2. Either connect the GitHub repo from Option A (best — it auto-updates), or
   drag-and-drop the project folder onto the Vercel dashboard.
3. Vercel gives you a live link like `maximus-client-reporter.vercel.app`.

Both options are 100% free for a tool like this.

---

## Files in this folder

| File | What it is |
|---|---|
| `index.html` | The page itself — the layout and all the controls |
| `styles.css` | The look: colors, spacing, mobile layout |
| `app.js` | The brain: CSV reading, math, and report writing |
| `README.md` | This guide |
