# Maximus Client Ads / SEO Reporter

Turns your weekly ad numbers into a client ready **email** or **text message**,
written in Zachary's actual voice by Google Gemini.

**Live tool:** https://zacharycaesarr.github.io/maximus-client-reporter/

Runs entirely in the browser. Nothing you type ever leaves your computer except
the finished numbers, which go to Google to be written up. Total hosting cost: **$0**.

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

**Never paste your API key into a chat, an email, or a file.** If it ever gets
out, delete it at the link above and make a new one. It takes ten seconds.

### Teach it your writing style

Also in **Settings**, open **Teach it your writing style**. Paste in real emails
or texts you have sent clients, as many as you want, and hit **Save my samples**.
The AI studies them on top of the built in ones. This also saves in your browser
only. The more real messages you paste, the more the output sounds like you.

---

## Two ways to get numbers in

### 1. Type the numbers (fastest, recommended)

This is the default. You are already looking at these numbers on the Ads Manager
home screen, so just copy them across.

- **Google Ads:** the four tiles on the Campaigns home screen give you Clicks,
  Impressions, Avg. CPC and Cost. Conversions is in the stats table below.
- **Meta:** Ads Manager shows Amount spent, Impressions, Link clicks and Results.
  You can also ask the built in Meta AI for a 7 day recap and read them off that.

Type them exactly as they appear. **$41.98**, **1.97K** and **3,132** all work.
Leave a box empty if you do not have that number and the report simply will not
mention it. Typing **0** is different from leaving it blank, so put a real 0 in
when there genuinely were no leads. That is what produces the honest
"leads are sitting at 0" paragraph instead of silence.

Tick **both** platforms to get one report covering Google and Meta together, each
with its own headed section, the way the real McClure emails are written.

Open **Add last period's numbers** and fill those in too if you want the
"up 33% vs last week" comparison lines. Skip it and the report just states this
period honestly with no comparisons.

**One thing to watch on Meta:** use **Link clicks**, not "Clicks (all)". Clicks
(all) counts likes, comments and profile taps, so it makes the numbers look
better than reality and it will not match the CTR the tool calculates. Meta's own
AI recap tends to quote the Clicks (all) version, so its CTR will read higher
than what this tool shows. The tool is being the honest one.

### 2. Upload a CSV

Better when you want the tool to do the week over week maths for you off real
daily data. You need **daily rows**, not one summary row.

**Google Ads:** Campaigns, set the date range to **at least double** what you are
reporting on (a 7 day report needs 14 or 30 days selected), click **Segment**,
choose **Time > Day**, then **Columns > Modify columns** and tick Cost, Clicks,
Impr., Conversions, CTR, Avg. CPC, Cost / conv. Then the **download icon**, and
pick **.csv**.

**Meta Ads:** Ads Manager, date range again at least double, **Breakdown > By
Time > Day**, then **Columns > Customise columns** and tick Amount spent,
Impressions, Link clicks, Results. Then **Export > Export table data > .csv**.

Google puts two junk lines at the top of that file and a "Total" line at the
bottom. The tool skips all of those automatically, so do not edit the file.

**Sanity check:** open the CSV. You should see one row per date. A single row for
the whole period means the Day segment did not get applied, so go back and redo
that step.

Two sample files are included, `sample-google-ads.csv` and `sample-meta-ads.csv`,
so you can try it before pulling real client data.

---

## Using it

1. Type your numbers in (or upload a CSV).
2. Pick the period and Email or Text Message.
3. Type the client's first name.
4. Optionally list website changes you made, what you are working on next, and
   any extra context (competitors raising bids, impression share, thanking them
   for a payment). The AI weaves these in naturally.
5. Hit **Generate My Report**.
6. Read it, edit anything directly in the box, hit **Copy**, paste into Gmail or Messages.

**Write it again** produces a completely fresh version from the same numbers,
worded differently. Useful when a sentence does not sound quite like you.

### "It sounds the same every time"

Look at the line just above the report. It always tells you which writer produced
what you are reading.

- **Written fresh by Gemini** means the AI wrote it. Every press of Generate or
  Write it again gives you genuinely different wording.
- **Written by the built in backup writer** means there is no API key saved in
  that browser, so you are getting fixed template sentences that will sound
  similar every time. Open Settings, paste your key, hit **Save key**.

The badge in the top right says the same thing at a glance: "AI writing on"
versus "Backup writer".

### Formatting and pasting

Section titles come out bold with a colon, bullets sit indented underneath, and
a few genuinely good numbers get lightly bolded. Emails keep the bullets stacked
tight, texts keep them spaced out for phone reading.

The **Copy** button copies both a formatted version and a plain version at once.
Gmail and Outlook take the formatted one so the bold survives the paste. Messages
apps take the plain one and get clean text with no stray symbols.

You can edit the report directly in the box before copying, including making
things bold with Ctrl+B.

---

## How the brain works, in plain English

1. **Reading.** Either takes the numbers you typed, or opens the CSV and skips
   the junk title rows Google adds, finding the real column headers on its own.
2. **Understanding.** For CSVs, works out which column is spend, clicks,
   impressions, leads and dates, even though Google and Meta name them
   differently. It knows to ignore average and rate columns, so "Cost / conv."
   never gets mistaken for spend.
3. **Maths.** Works out CTR, cost per click and cost per lead from the raw
   numbers, and compares this period against the one before it.
4. **Writing.** Sends those finished numbers, plus your real past emails and
   texts as writing samples, to Gemini, which writes a fresh report every time.

Three guardrails matter here:

- **It cannot invent numbers.** Gemini is handed a locked list of figures and is
  instructed to use only those. If a metric is missing, it is told not to mention it.
- **It never merges the platforms.** Google and Meta stay in separate sections
  and never get added together into a fake combined total.
- **No em dashes, ever.** Gemini is told never to use them, and then every
  response is run through a cleaner that strips out any that slip through and
  replaces them with commas. Same for curly quotes and stray markdown symbols.

If the internet is down, the key is missing, or Google rate limits you, a built
in template writer takes over automatically so you always get something sendable.
You will see a short note explaining what happened.

---

## Cost

The Gemini free tier covers this comfortably. Each report is a small request, so
a normal week of client reporting stays well inside the free allowance. GitHub
Pages hosting is free with no limits that matter here.

---

## Testing it on your own computer first

```bash
python -m http.server 8000
```

Run that inside the project folder, then open http://localhost:8000 in your browser.

If you change a file and the page does not seem to update, hold **Ctrl** and press
**F5** to force it to reload properly. Browsers cache the script file aggressively.

---

## Updating the live site later

```bash
git add -A && git commit -m "Describe what you changed" && git push
```

The live link updates about a minute later.

---

## Files

| File | What it is |
|---|---|
| `index.html` | The page: number boxes, CSV upload, all the selectors, the output area |
| `styles.css` | The look: dark theme, gold accents, mobile layout |
| `app.js` | The brain: number reading, CSV parsing, maths, Gemini prompt, backup writer |
| `sample-google-ads.csv` | Fake Google export for testing |
| `sample-meta-ads.csv` | Fake Meta export for testing |
| `.claude/launch.json` | Lets Claude Code start the local test server |
| `.gitignore` | Keeps real client CSVs and any secrets out of GitHub |

---

## Not built yet

- **SEO reporting.** The title says Ads / SEO but only ads are wired up. Search
  Console data, rankings and organic traffic are still to come.
- **Impression share.** Zachary talks about this a lot ("Halo 57%, we hold 32%").
  For now, put those figures in the **Anything else to mention** box and the AI
  will use them.
- **Report history.** Nothing remembers what you sent last week.
