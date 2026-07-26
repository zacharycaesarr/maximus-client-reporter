# Maximus Client Ads / SEO Reporter

Turns a raw Google Ads or Meta Ads CSV export into a client ready **email** or
**text message**, written in Zachary's actual voice by Google Gemini.

**Live tool:** https://zacharycaesarr.github.io/maximus-client-reporter/

Runs entirely in the browser. Your client's CSV file never leaves your computer.
Total hosting cost: **$0**.

---

## First time setup (one minute, do this once per device)

1. Get a free Gemini API key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
2. Open the tool, click **Settings** in the top right.
3. Paste the key in, click **Save key**. The badge flips to "AI writing on".

The key is saved in that browser only. It is never written into any file and
never uploaded to GitHub, so the public link stays safe to share. You will need
to repeat this on your phone the first time you use it there.

If you skip this step the tool still works, it just uses the built in backup
writer instead of AI.

---

## Which CSV do I actually download?

This is the part that trips people up. You need **daily rows**, not one summary
row, because that is what lets the tool compare this week against last week.

### Google Ads

1. Sign in and pick the client account.
2. In the left menu go to **Campaigns**. (Any stats table works, but Campaigns
   is the simplest.)
3. Set the date range in the top right. **Pick at least double the period you
   want to report on.** Reporting on 7 days means selecting "Last 30 days" or
   a custom 14 day range. Without the earlier days there is nothing to compare
   against.
4. Click **Segment** (the icon above the table) and choose **Time > Day**.
   The table should now show one row per day. This step is the important one.
5. Click **Columns > Modify columns** and make sure these are ticked:
   Cost, Clicks, Impr., Conversions, CTR, Avg. CPC, Cost / conv.
   Conversions is not always on by default, and without it the report cannot
   talk about leads.
6. Click the **download icon** above the table and choose **.csv**.
   Do not pick .xlsx or Google Sheets, the tool reads .csv only. "Excel CSV"
   also works fine.

Google puts two junk lines at the very top of that file (the report name and
the date range) and a "Total" line at the bottom. The tool skips all of those
automatically, so do not edit the file.

### Meta Ads (Facebook and Instagram)

1. Open **Ads Manager** and pick the client account.
2. Set the date range, again **at least double** the period you are reporting on.
3. Open **Breakdown > By Time > Day**. This gives you one row per day.
4. Open **Columns > Customise columns** and make sure these are ticked:
   Amount spent, Impressions, Link clicks, Results, plus Reach if you want it.
   Use **Link clicks**, not "Clicks (all)". Clicks (all) counts likes, comments
   and profile taps, so it makes the numbers look better than reality. The tool
   automatically prefers Link clicks when both are present.
5. Click **Reports** or the **Export** button in the top right and choose
   **Export table data**, then pick **.csv**.

On Meta, the "Results" column shows whatever that campaign is optimised for.
For a lead campaign that is leads. For a traffic campaign it may be blank,
which is normal, and the tool will just leave leads out of the report rather
than inventing a number.

### Quick sanity check

Open the CSV. You should see one row per date. If you see a single row for the
whole period, the day segment or breakdown did not get applied, so go back and
redo that step.

Two sample files are included in this project, `sample-google-ads.csv` and
`sample-meta-ads.csv`, so you can try the tool before pulling real client data.

---

## Using it

1. Upload the CSV.
2. Pick the platform, the date range, and Email or Text Message.
3. Type the client's first name.
4. Optionally list what you are working on next, one item per line, and add any
   extra context (a website fix, competitors raising bids, thanking them for a
   payment). The AI weaves these in naturally.
5. Hit **Generate My Report**.
6. Read it, edit anything you want directly in the box, hit **Copy**, paste into
   Gmail or Messages.

**Write it again** produces a completely fresh version from the same numbers,
worded differently. Useful when a sentence does not sound quite like you.

---

## How the brain works, in plain English

1. **Reading.** Opens the CSV and skips the junk title rows Google adds, finding
   the real column headers on its own.
2. **Understanding.** Works out which column is spend, clicks, impressions,
   leads and dates, even though Google and Meta name them differently. It also
   knows to ignore average and rate columns, so "Cost / conv." never gets
   mistaken for spend.
3. **Maths.** Totals your chosen period counting back from the newest date in
   the file, then totals the period immediately before it, and calculates spend,
   clicks, impressions, leads, CTR, cost per click and cost per lead for both.
4. **Writing.** Sends those finished numbers, plus your real past emails and
   texts as writing samples, to Gemini, which writes a fresh report every time.

Two guardrails matter here:

- **It cannot invent numbers.** Gemini is handed a locked list of figures and is
  instructed to use only those. If a metric is missing from the export, it is
  told not to mention it at all.
- **No em dashes, ever.** Gemini is told never to use them, and then every
  response is run through a cleaner that strips out any that slip through and
  replaces them with commas. Same for curly quotes and stray markdown symbols.

If the internet is down, the key is missing, or Google rate limits you, a built
in template writer takes over automatically so you always get something sendable.
You will see a short note explaining what happened.

---

## Cost

The Gemini free tier covers this comfortably. Each report is a small request,
so a normal week of client reporting stays well inside the free allowance.
GitHub Pages hosting is free with no limits that matter here.

---

## Updating the live site later

The project folder is a git repository already connected to GitHub. To publish
changes:

```bash
cd "C:/Users/hitso/Projects/maximus-client-reporter" && git add -A && git commit -m "Describe what you changed" && git push
```

The live link updates about a minute later.

---

## Files

| File | What it is |
|---|---|
| `index.html` | The page: upload box, all the selectors, the output area |
| `styles.css` | The look: dark theme, gold accents, mobile layout |
| `app.js` | The brain: CSV reading, maths, Gemini prompt, backup writer |
| `sample-google-ads.csv` | Fake Google export for testing |
| `sample-meta-ads.csv` | Fake Meta export for testing |
| `.gitignore` | Keeps real client CSVs and any secrets out of GitHub |
