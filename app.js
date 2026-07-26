/* ============================================================
   Maximus Client Reporter - the "brain"
   ------------------------------------------------------------
   Plain-English map of this file:

   PART 1  READING THE FILE   opens the CSV, skips Google's junk
                              header rows, finds the real columns
   PART 2  UNDERSTANDING IT   works out which column is spend,
                              clicks, impressions, leads, dates
   PART 3  DOING THE MATH     totals for your chosen period, plus
                              the period right before it, so we can
                              honestly say "up 33% vs last week"
   PART 4  WRITING IT         sends the numbers plus your writing
                              samples to Gemini, which writes the
                              report fresh every time. If there's
                              no API key or the internet is down,
                              a built-in backup writer takes over.

   Your API key is stored only in this browser. It is never put in
   any file and never pushed to GitHub.
   ============================================================ */

"use strict";

/* ---------- shortcut for grabbing page elements ---------- */
const el = (id) => document.getElementById(id);

const fileInput = el("fileInput");
const dropzone = el("dropzone");
const fileStatus = el("fileStatus");
const generateBtn = el("generateBtn");
const genNote = el("genNote");
const outputText = el("outputText");
const outputPlaceholder = el("outputPlaceholder");
const copyBtn = el("copyBtn");
const regenBtn = el("regenBtn");
const statsStrip = el("statsStrip");
const charCount = el("charCount");
const apiKeyInput = el("apiKey");
const saveKeyBtn = el("saveKeyBtn");
const clearKeyBtn = el("clearKeyBtn");
const keyStatus = el("keyStatus");
const modelSelect = el("modelSelect");
const writerBadge = el("writerBadge");

/* things the app remembers while you use it */
let csvRows = null;
let lastStats = null;

/* ============================================================
   PART 0: API KEY STORAGE (stays in your browser only)
   ============================================================ */

const KEY_STORE = "maximus_gemini_key";
const MODEL_STORE = "maximus_gemini_model";

function loadSavedKey() {
  const saved = localStorage.getItem(KEY_STORE);
  if (saved) {
    apiKeyInput.value = saved;
    setKeyStatus("Key saved in this browser. AI writing is on.", true);
  } else {
    setKeyStatus("No key saved yet. The backup writer will be used.", false);
  }
  const savedModel = localStorage.getItem(MODEL_STORE);
  if (savedModel) modelSelect.value = savedModel;
  updateWriterBadge();
}

function setKeyStatus(msg, ok) {
  keyStatus.textContent = msg;
  keyStatus.className = "key-status " + (ok ? "ok" : "warn");
}

saveKeyBtn.addEventListener("click", () => {
  const val = apiKeyInput.value.trim();
  if (!val) {
    setKeyStatus("Paste your Gemini API key into the box first.", false);
    return;
  }
  localStorage.setItem(KEY_STORE, val);
  localStorage.setItem(MODEL_STORE, modelSelect.value);
  setKeyStatus("Saved. AI writing is on for this browser.", true);
  updateWriterBadge();
});

clearKeyBtn.addEventListener("click", () => {
  localStorage.removeItem(KEY_STORE);
  apiKeyInput.value = "";
  setKeyStatus("Key removed from this browser.", false);
  updateWriterBadge();
});

modelSelect.addEventListener("change", () => {
  localStorage.setItem(MODEL_STORE, modelSelect.value);
});

function getKey() {
  return (localStorage.getItem(KEY_STORE) || "").trim();
}

function updateWriterBadge() {
  if (getKey()) {
    writerBadge.textContent = "AI writing on";
    writerBadge.className = "writer-badge on";
  } else {
    writerBadge.textContent = "Backup writer";
    writerBadge.className = "writer-badge off";
  }
}

/* ============================================================
   PART 1: READING THE FILE
   ============================================================ */

/* Splits CSV text into rows and cells, correctly handling quoted
   cells like "1,234" that contain commas inside them. */
function parseCSV(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // strip Excel's invisible marker
  const rows = [];
  let row = [], cell = "", inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else cell += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(cell); cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      rows.push(row); row = [];
    } else {
      cell += c;
    }
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/* Google Ads puts a couple of title lines at the top of its CSV
   ("Campaign report", the date range, etc.) before the real column
   headers. This scans the first 12 rows and picks the one that
   actually looks like a header row. */
function findHeaderRow(rows) {
  const clues = /(day|date|cost|spend|amount|click|impr|conv|result|lead|reach|reporting)/i;
  let best = -1, bestScore = 0;
  for (let i = 0; i < Math.min(rows.length, 12); i++) {
    const score = rows[i].filter((c) => clues.test(c)).length;
    if (score > bestScore) { bestScore = score; best = i; }
  }
  return bestScore >= 2 ? best : -1;
}

/* ============================================================
   PART 2: UNDERSTANDING THE COLUMNS
   ============================================================ */

/* Google and Meta name their columns differently, so for each
   metric we try a list of possible names, most specific first. */
const COLUMN_GUESSES = {
  date: [
    /^day$/i, /^date$/i, /^reporting starts$/i, /^week$/i, /^month$/i,
    /\bday\b/i, /\bdate\b/i,
  ],
  spend: [
    /^cost$/i, /^amount spent/i, /^spend$/i, /^amount spent \(.*\)$/i, /\bcost\b/i,
  ],
  clicks: [
    /^link clicks$/i, /^clicks$/i, /^clicks \(all\)$/i, /^clicks\.?$/i, /\bclicks?\b/i,
  ],
  impressions: [
    /^impr\.?$/i, /^impressions$/i, /^reach$/i, /\bimpr/i,
  ],
  conversions: [
    /^conversions$/i, /^conv\.?$/i, /^results$/i, /^leads$/i,
    /^website leads$/i, /^on-facebook leads$/i, /^all conv\.?$/i,
  ],
};

/* Words that mean a column is an average or a rate, not a raw
   count. Stops "Cost per conversion" being mistaken for spend. */
const NOT_A_COUNT = /(cost per|per conv|per result|per click|per 1|rate|avg|average|\bctr\b|\bcpc\b|\bcpm\b|value|share|%|percent)/i;

function mapColumns(headers) {
  const used = new Set();
  const map = {};
  for (const [metric, patterns] of Object.entries(COLUMN_GUESSES)) {
    for (const pattern of patterns) {
      const idx = headers.findIndex(
        (h, i) =>
          !used.has(i) &&
          pattern.test(h.trim()) &&
          (metric === "date" || !NOT_A_COUNT.test(h))
      );
      if (idx !== -1) { map[metric] = idx; used.add(idx); break; }
    }
  }
  return map;
}

/* Turns "$1,234.56" or "1 234" or "22%" into a plain number */
function toNumber(str) {
  if (str == null) return 0;
  const n = parseFloat(String(str).replace(/[^0-9.\-]/g, ""));
  return isNaN(n) ? 0 : n;
}

/* Understands the date formats Google and Meta actually export */
function toDate(str) {
  if (!str) return null;
  const s = String(str).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);           // 2026-07-20
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);             // 7/20/2026
  if (m) return new Date(+m[3], +m[1] - 1, +m[2]);
  m = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/);   // Jul 20, 2026
  if (m) {
    const d = new Date(m[1] + " " + m[2] + ", " + m[3]);
    if (!isNaN(d)) return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  return null;
}

/* ============================================================
   PART 3: DOING THE MATH
   ============================================================ */

function analyze(rows, rangeDays) {
  const headerIdx = findHeaderRow(rows);
  if (headerIdx === -1) {
    throw new Error("I could not find the column headers in this file. Make sure it is a CSV exported straight from Google Ads or Meta Ads Manager.");
  }
  const headers = rows[headerIdx].map((h) => h.trim());
  const cols = mapColumns(headers);

  if (cols.spend == null && cols.clicks == null && cols.impressions == null) {
    throw new Error("This file does not seem to contain ad stats (no spend, clicks or impressions column found). Double check you exported the right report.");
  }

  /* collect the data rows, skipping any "Total" summary lines */
  const dataRows = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const first = (rows[i][0] || "").trim().toLowerCase();
    if (first.startsWith("total")) continue;
    dataRows.push(rows[i]);
  }
  if (!dataRows.length) throw new Error("The file has column headers but no data rows underneath them.");

  const dated = dataRows
    .map((r) => ({ row: r, date: cols.date != null ? toDate(r[cols.date]) : null }))
    .filter((d) => cols.date == null || d.date);

  const hasDates = cols.date != null && dated.some((d) => d.date);

  const sum = (list, colIdx) =>
    colIdx == null ? 0 : list.reduce((acc, d) => acc + toNumber(d.row[colIdx]), 0);

  const totalsOf = (list) => {
    const spend = sum(list, cols.spend);
    const clicks = sum(list, cols.clicks);
    const impressions = sum(list, cols.impressions);
    const conversions = sum(list, cols.conversions);
    return {
      spend, clicks, impressions, conversions,
      ctr: impressions > 0 ? (clicks / impressions) * 100 : 0,
      cpc: clicks > 0 ? spend / clicks : 0,
      cpl: conversions > 0 ? spend / conversions : 0,
      days: list.length,
    };
  };

  let current, previous = null, dateLabel = "";

  if (hasDates) {
    /* count backwards from the newest date IN THE FILE, so older
       exports still analyse correctly */
    const newest = new Date(Math.max(...dated.map((d) => d.date.getTime())));
    const dayMs = 86400000;
    const currentStart = new Date(newest.getTime() - (rangeDays - 1) * dayMs);
    const prevStart = new Date(currentStart.getTime() - rangeDays * dayMs);

    const inCurrent = dated.filter((d) => d.date >= currentStart);
    const inPrevious = dated.filter((d) => d.date >= prevStart && d.date < currentStart);

    current = totalsOf(inCurrent);
    if (inPrevious.length) previous = totalsOf(inPrevious);

    const fmt = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    dateLabel = fmt(currentStart) + " to " + fmt(newest);
    if (!inCurrent.length) {
      throw new Error("No rows fell inside the last " + rangeDays + " days of this file. Try a wider date range, or re-export with more days of data.");
    }
  } else {
    current = totalsOf(dated);
    dateLabel = "whole file (no daily dates found)";
  }

  const missing = [];
  if (cols.spend == null) missing.push("spend");
  if (cols.clicks == null) missing.push("clicks");
  if (cols.impressions == null) missing.push("impressions");
  if (cols.conversions == null) missing.push("conversions or leads");

  return { current, previous, hasDates, rangeDays, dateLabel, missing, headers };
}

/* percent change between two numbers */
function pctChange(now, before) {
  if (!before) return null;
  return ((now - before) / before) * 100;
}

/* ============================================================
   PART 4: WRITING THE REPORT
   ============================================================ */

/* ---- number formatting helpers ---- */
const money = (n) => "$" + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const whole = (n) => Math.round(n).toLocaleString("en-US");
const pct1 = (n) => (Math.round(n * 100) / 100).toFixed(2).replace(/0+$/, "").replace(/\.$/, "") + "%";
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function periodWord(days) {
  return days === 7 ? "week" : days === 14 ? "past two weeks" : "past month";
}
function prevPeriodWord(days) {
  return days === 7 ? "last week" : days === 14 ? "the two weeks before" : "the month before";
}

/* ------------------------------------------------------------
   THE DASH SCRUBBER
   You never want em dashes or en dashes in client messages,
   because they read as AI-written. Gemini is told not to use
   them, and this cleans up any that slip through anyway.
   ------------------------------------------------------------ */
function scrubDashes(text) {
  return text
    .replace(/\s*[—–]\s*/g, ", ")  // dash between words becomes a comma
    .replace(/,\s*,/g, ",")                   // tidy any doubled commas
    .replace(/,\s*\./g, ".")                  // tidy ", ." into "."
    .replace(/\s+,/g, ",")                    // no space before a comma
    .replace(/[‘’]/g, "'")          // curly quotes to straight
    .replace(/[“”]/g, '"')
    .replace(/^\s*[*#]+\s*/gm, "")            // strip stray markdown headers
    .replace(/\*\*/g, "")                     // strip bold markers
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\n\n(Zachary\.?)\s*$/i, "\n$1") // keep "Best," and "Zachary" together
    .trim();
}

/* ------------------------------------------------------------
   THE DATA BLOCK
   Turns the maths into a plain list of facts. This is the only
   source of numbers the AI is allowed to use, which is what stops
   it inventing statistics.
   ------------------------------------------------------------ */
function buildDataBlock(stats) {
  const { current: c, previous: p } = stats;
  const lines = [];
  const withChange = (label, nowStr, nowVal, prevVal, prevStr) => {
    if (!p || !prevVal) { lines.push(label + ": " + nowStr); return; }
    const d = pctChange(nowVal, prevVal);
    lines.push(
      label + ": " + nowStr + " (previous period: " + prevStr +
      ", change " + (d >= 0 ? "+" : "") + Math.round(d * 10) / 10 + "%)"
    );
  };

  withChange("Spend", money(c.spend), c.spend, p && p.spend, p ? money(p.spend) : "");
  withChange("Clicks", whole(c.clicks), c.clicks, p && p.clicks, p ? whole(p.clicks) : "");
  withChange("Impressions (times the ads were shown)", whole(c.impressions), c.impressions, p && p.impressions, p ? whole(p.impressions) : "");

  if (p && p.conversions === 0 && c.conversions > 0) {
    lines.push("Leads / conversions: " + whole(c.conversions) + " (previous period: 0, so this is the first batch of leads)");
  } else {
    withChange("Leads / conversions", whole(c.conversions), c.conversions, p && p.conversions, p ? whole(p.conversions) : "");
  }

  if (c.cpl > 0) {
    withChange("Cost per lead", money(c.cpl), c.cpl, p && p.cpl, p ? money(p.cpl) : "");
  } else if (c.clicks > 0) {
    lines.push("Cost per lead: not available, there were no leads this period");
  }
  if (c.impressions > 0) {
    withChange("Click-through rate", pct1(c.ctr), c.ctr, p && p.ctr, p ? pct1(p.ctr) : "");
  }
  if (c.cpc > 0) {
    withChange("Cost per click", money(c.cpc), c.cpc, p && p.cpc, p ? money(p.cpc) : "");
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------
   THE VOICE
   These are Zachary's real messages, given to the AI as examples
   so it copies the rhythm, honesty and phrasing.
   ------------------------------------------------------------ */
const VOICE_PROMPT = `You are ghostwriting a client update as Zachary Maximus, who runs MaxMarket, a small digital marketing agency doing Google Ads, Meta Ads, SEO and websites for local businesses like realtors, contractors and pet containment companies. You are writing to a non-technical small business owner.

ABSOLUTE RULES, IN ORDER OF IMPORTANCE:
1. NEVER use an em dash or an en dash. Not once, anywhere. Use commas, periods, or parentheses instead. This is the single most important rule and breaking it ruins the message.
2. Never invent, guess or estimate a number. Use ONLY the numbers in the DATA block. If a metric is missing or zero, either say so honestly or leave it out entirely. Never state a percentage that is not in the DATA block.
3. Never use these words: leverage, synergy, utilize, robust, delve, landscape, testament, elevate, unlock, game changer, seamless, cutting edge, in today's world.
4. Never open with "I hope this email finds you well" or similar filler.
5. Do not use markdown formatting. No asterisks, no hash symbols, no bold markers. Plain text only, using "- " for bullets.

HOW ZACHARY WRITES. Study these real messages he has sent:

REAL TEXT MESSAGE 1:
"Alright sir here are the change notes for this past week!

+++ So here is our ad breakdown over the past week +++:

- so we're getting some good traction this month! in the past 30 days, conversions are up 33% and cost per conversion down by 21% over the past month of June.
- Our conversions doubled compared to the previous week. Awesome!
- There's a significant drop in lead cost. It's $79.76 compared to $141.79 last week. This is great, that equals to around a 44% reduction.
- Our spend increased slightly this week (5%), but that's only because of Halo and Invisible increasing their bids for the July quarter.
- Mobile were 100% of our conversions this past week, that's why I really am doing some structural changes to the website to make it more user-friendly.
- Halo and Invisible are holding a vast majority of the impression share. However, we are holding 32%. That's an insane amount compared to these triple-A corporations!

Overall a really really good week of scaled progress. And also let me know as always with any questions!"

REAL TEXT MESSAGE 2:
"Hey there, got some more patch notes for you this week to see how things are going!

- So over the past month, we've gotten a 57% increase in conversion volume compared to last month.
- Our CPC (cost per conversion) has also gotten tons better, with a decrease of 37.52% ($126.44). Also for the past 30 days.
- We've gotten a 61% increase in conversion rate compared to last month.
- my next steps for the next few weeks are going to try and increase our impression share. Halo collar and Invisible are appearing in 53% of the relevant searches. We are 31% of the other (which is still awesome), but we need to get a good foothold of beating their bids locally.
- Our leads did go down this past week, but this was expected since the prior week before that was so high.

great progress sir, hope you doing well!"

REAL EMAIL:
"Hi Katie,

I got the weekly data back and both platforms are really becoming more efficient. We're pulling in higher quality engagement like we talked about, and the budget is stabilizing. However, we still haven't turned any clicks into actual leads yet. Here's exactly where we stand:

Google Ads

- CTR jumped to 3.17%, a massive increase from last week's 1.8%.
- Impressions dropped to 882 (from 1.22K), but clicks increased to 28. The algorithm is weeding out window shoppers and finding higher intent traffic, but 28 clicks a week is still a very slow burn.
- We spent $22.68 this week. Pacing is much more optimized compared to last week's under spending, keeping us right on track for the target budget.

What I'm Tweaking

- Conversion Optimization: This is my top priority. I'm going in the back end of the WordPress site to audit the lead forms and click to call buttons, especially on mobile, to ensure nothing's broken and the process is completely frictionless.
- Keyword Recommendations: I'm going to inject more high intent terms around farm, land and estate brokerage, and then run a negative keyword sweep to block irrelevant searches and save your budget.

Let me know if you have any questions on this. Either way, the campaigns are doing the initial job we wanted them to perfectly. Rest assured though Katie, I'm focused on getting these clicks to actually start talking to us.

Best,
Zachary"

VOICE NOTES:
- Warm, direct, a bit casual. Sounds like a real person typing quickly, not a polished agency template.
- Uses "- " dash bullets. States a number, then immediately explains what it MEANS for the business owner in everyday words.
- Radically honest when numbers are bad. He says the bad thing plainly, then says exactly what he is doing about it. Never spins a bad week as good.
- Occasional genuine enthusiasm: "Awesome!", "That's a really good sign", "insane amount", "tons better".
- Translates jargon inline the first time, for example "CTR (click-through rate)".
- Emails end with a reassurance line and then "Best," on its own line and "Zachary" on the next.
- Texts are shorter and looser, and end casually, for example "great progress, hope you doing well!" or "let me know as always with any questions!".`;

/* Builds the specific instruction for this one report */
function buildUserPrompt(stats, opts) {
  const platformName = opts.platform === "google" ? "Google Ads" : "Meta Ads (Facebook and Instagram)";
  const period = periodWord(stats.rangeDays);
  const isEmail = opts.outputType === "email";

  const steps = (opts.nextSteps || "")
    .split("\n").map((s) => s.trim().replace(/^[-*•]\s*/, "")).filter(Boolean);

  let out = "Write a " + (isEmail ? "client EMAIL report" : "client TEXT MESSAGE update") + ".\n\n";
  out += "CLIENT NAME: " + (opts.clientName || "the client") + "\n";
  out += "PLATFORM: " + platformName + "\n";
  out += "PERIOD: the " + period + " (" + stats.dateLabel + ")";
  out += stats.previous
    ? ", compared against the " + stats.rangeDays + " days immediately before that.\n"
    : ". There is no earlier period to compare against, so do NOT make any comparison claims like 'up from last week'.\n";

  out += "\nDATA (the only numbers you may use):\n" + buildDataBlock(stats) + "\n";

  if (stats.missing.length) {
    out += "\nNOT AVAILABLE in this export, so do not mention: " + stats.missing.join(", ") + ".\n";
  }
  if (!stats.hasDates) {
    out += "\nNOTE: this export had no daily dates, so these are totals for the whole file. Do not imply a week-over-week trend.\n";
  }
  if (stats.current.conversions === 0 && stats.current.clicks > 0) {
    out += "\nIMPORTANT: there were ZERO leads this period. Be honest about that the way Zachary is, then reassure the client about what is being checked next.\n";
  }
  if (steps.length) {
    out += "\nWHAT ZACHARY IS WORKING ON NEXT (include these, expanded into his voice):\n" +
           steps.map((s) => "- " + s).join("\n") + "\n";
  }
  if (opts.extraNotes && opts.extraNotes.trim()) {
    out += "\nEXTRA CONTEXT FROM ZACHARY (weave this in naturally):\n" + opts.extraNotes.trim() + "\n";
  }

  out += "\nFORMAT:\n";
  if (isEmail) {
    out += "Start with a greeting line to " + (opts.clientName || "the client") + ". Then a short intro sentence or two setting up how the period went. Then the stats as dash bullets, each one explained in plain English. ";
    out += steps.length ? "Then a short section for what is coming next. " : "";
    out += "Then a closing reassurance line, then 'Best,' on its own line and 'Zachary' on the line after.\n";
    out += "Length: roughly 150 to 250 words.\n";
  } else {
    out += "Casual opener like his real texts. Then dash bullets, shorter and punchier than the email version. Then a warm one line sign off.\n";
    out += "Length: roughly 90 to 160 words. Keep it tight, this is a text message.\n";
    out += opts.useEmojis
      ? "You may use one or two light emojis total, but only where genuinely warranted by good news.\n"
      : "Do not use any emojis.\n";
  }
  out += "\nOutput ONLY the message itself, ready to paste and send. No subject line, no preamble, no explanation of what you wrote. And remember rule 1: absolutely no em dashes or en dashes.";
  return out;
}

/* ------------------------------------------------------------
   CALLING GEMINI
   ------------------------------------------------------------ */
async function generateWithGemini(stats, opts) {
  const key = getKey();
  const model = modelSelect.value;

  const body = {
    systemInstruction: { parts: [{ text: VOICE_PROMPT }] },
    contents: [{ role: "user", parts: [{ text: buildUserPrompt(stats, opts) }] }],
    generationConfig: {
      temperature: 1.15,      // higher means more variety between reports
      topP: 0.95,
      maxOutputTokens: 4000,  // generous, because thinking uses part of this
      thinkingConfig: { thinkingLevel: "low" },
    },
  };

  const url = "https://generativelanguage.googleapis.com/v1beta/models/" +
              encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(key);

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  const json = await res.json().catch(() => null);

  if (!res.ok) {
    const msg = (json && json.error && json.error.message) || ("HTTP " + res.status);
    if (res.status === 401 || res.status === 403 || /API key not valid|invalid authentication/i.test(msg)) {
      throw new Error("Google rejected that API key. Open Settings, paste the key again (watch for extra spaces), and hit Save key.");
    }
    if (res.status === 429) {
      throw new Error("Google says you have hit the free rate limit for now. Wait a minute and try again, or use the backup writer.");
    }
    if (res.status === 404) {
      throw new Error("The model '" + model + "' is not available on your key. Pick a different model in Settings.");
    }
    throw new Error("Gemini error: " + msg);
  }

  const cand = json && json.candidates && json.candidates[0];
  if (!cand) throw new Error("Gemini returned nothing. Try again, or switch models in Settings.");

  const text = (cand.content && cand.content.parts || [])
    .map((p) => p.text || "").join("").trim();

  if (!text) {
    if (cand.finishReason === "MAX_TOKENS") {
      throw new Error("Gemini ran out of room before writing. Try a different model in Settings.");
    }
    throw new Error("Gemini returned an empty message (reason: " + (cand.finishReason || "unknown") + "). Try again.");
  }
  return scrubDashes(text);
}

/* ------------------------------------------------------------
   THE BACKUP WRITER
   Used when there is no API key, or Gemini is unreachable. Not as
   varied as the AI, but it never fails and costs nothing.
   ------------------------------------------------------------ */
function buildBullets(stats) {
  const { current: c, previous: p, rangeDays } = stats;
  const period = periodWord(rangeDays);
  const prevPeriod = prevPeriodWord(rangeDays);
  const lines = [];

  if (c.impressions > 0) {
    const ctrDelta = p ? pctChange(c.ctr, p.ctr) : null;
    if (ctrDelta != null && ctrDelta > 15) {
      lines.push(pick([
        "CTR jumped to " + pct1(c.ctr) + ", a big increase from " + prevPeriod + "'s " + pct1(p.ctr) + ".",
        "Our click-through rate climbed to " + pct1(c.ctr) + ", up from " + pct1(p.ctr) + " " + prevPeriod + ". People are responding to the ads.",
      ]));
    } else if (ctrDelta != null && ctrDelta < -15) {
      lines.push("CTR dipped to " + pct1(c.ctr) + " from " + pct1(p.ctr) + " " + prevPeriod + ". I'm keeping an eye on it, this usually evens out as the algorithm re-learns.");
    } else {
      lines.push("Click-through rate is sitting at " + pct1(c.ctr) + " for the " + period + ".");
    }

    const impDelta = p ? pctChange(c.impressions, p.impressions) : null;
    const clickDelta = p ? pctChange(c.clicks, p.clicks) : null;
    if (impDelta != null && impDelta < -10 && clickDelta != null && clickDelta > 0) {
      lines.push("Impressions dropped to " + whole(c.impressions) + " (from " + whole(p.impressions) + "), but clicks increased to " + whole(c.clicks) + ". The algorithm is weeding out window shoppers and finding higher intent traffic.");
    } else {
      lines.push("The ads were seen " + whole(c.impressions) + " times this " + period + ", bringing in " + whole(c.clicks) + " clicks.");
    }
  } else if (c.clicks > 0) {
    lines.push("We brought in " + whole(c.clicks) + " clicks over the " + period + ".");
  }

  if (c.spend > 0) {
    const spendDelta = p ? pctChange(c.spend, p.spend) : null;
    if (spendDelta != null && Math.abs(spendDelta) < 8) {
      lines.push("We spent " + money(c.spend) + " this " + period + ". Pacing is nice and steady, keeping us right on track for the target budget.");
    } else if (spendDelta != null && spendDelta > 0) {
      lines.push("Our spend increased slightly this " + period + " (" + Math.round(spendDelta) + "%) at " + money(c.spend) + ", which is usually competitors raising their bids. We keep pace so we don't lose ground.");
    } else if (spendDelta != null) {
      lines.push("Our overall spend went down (good) to " + money(c.spend) + ", around " + Math.abs(Math.round(spendDelta)) + "% less than " + prevPeriod + ".");
    } else {
      lines.push("Total spend for the " + period + " was " + money(c.spend) + ".");
    }
  }

  if (c.conversions > 0) {
    const convDelta = p ? pctChange(c.conversions, p.conversions) : null;
    if (p && p.conversions === 0) {
      lines.push({ text: "We landed " + whole(c.conversions) + " lead" + (c.conversions === 1 ? "" : "s") + " this " + period + ", up from zero " + prevPeriod + ". That's the turn we were waiting for.", emoji: "🎯" });
    } else if (convDelta != null && convDelta >= 90) {
      lines.push({ text: "Our conversions " + (convDelta <= 110 ? "doubled" : "jumped " + Math.round(convDelta) + "%") + " compared to " + prevPeriod + ", " + whole(c.conversions) + " total. Awesome!", emoji: "🎯" });
    } else if (convDelta != null && convDelta > 0) {
      lines.push({ text: "Conversions are up " + Math.round(convDelta) + "% over " + prevPeriod + ", " + whole(c.conversions) + " total for the " + period + ". That's a really good sign.", emoji: "👍" });
    } else if (convDelta != null && convDelta < 0) {
      lines.push("Our leads did go down this " + period + " (" + whole(c.conversions) + " total), but some pullback is normal after a strong stretch. The longer trend is what matters.");
    } else {
      lines.push({ text: "We landed " + whole(c.conversions) + " lead" + (c.conversions === 1 ? "" : "s") + " this " + period + ".", emoji: "👍" });
    }

    if (c.cpl > 0) {
      const cplDelta = p && p.cpl > 0 ? pctChange(c.cpl, p.cpl) : null;
      if (cplDelta != null && cplDelta < -10) {
        lines.push("There's a significant drop in lead cost. It's " + money(c.cpl) + " compared to " + money(p.cpl) + " " + prevPeriod + ", that equals around a " + Math.abs(Math.round(cplDelta)) + "% reduction.");
      } else if (cplDelta != null && cplDelta > 10) {
        lines.push("Cost per lead came in at " + money(c.cpl) + ", up from " + money(p.cpl) + ". I'm making adjustments to bring that back down.");
      } else {
        lines.push("Each lead is costing us about " + money(c.cpl) + " right now.");
      }
    }
  } else if (c.clicks > 0) {
    lines.push("Leads are sitting at 0 for this " + period + ". The clicks are coming in, so the ads are doing their job. My focus now is making sure nothing between the click and the contact form is causing drop off.");
  }

  if (c.cpc > 0 && p && p.cpc > 0) {
    const cpcDelta = pctChange(c.cpc, p.cpc);
    if (cpcDelta < -15) {
      lines.push("Our cost per click has also gotten tons better, " + money(c.cpc) + " now, a decrease of " + Math.abs(Math.round(cpcDelta)) + "%.");
    }
  }
  return lines;
}

function generateWithTemplates(stats, opts) {
  const isEmail = opts.outputType === "email";
  const period = periodWord(stats.rangeDays);
  const platformName = opts.platform === "google" ? "Google Ads" : "Meta";
  const steps = (opts.nextSteps || "").split("\n").map((s) => s.trim().replace(/^[-*•]\s*/, "")).filter(Boolean);

  const bullets = buildBullets(stats).map((l) => {
    if (typeof l === "string") return "- " + l;
    return "- " + l.text + (!isEmail && opts.useEmojis && l.emoji ? " " + l.emoji : "");
  }).join("\n\n");

  if (isEmail) {
    const intro = stats.current.conversions > 0
      ? "I got the data back for the " + period + " and there's some good movement here. Here's exactly where we stand:"
      : "I got the data back for the " + period + ". The campaigns are getting more efficient, but I want to be straight with you about where we are:";
    const next = steps.length ? "\n\nWhat I'm Working On Next\n\n" + steps.map((s) => "- " + s).join("\n\n") : "";
    return scrubDashes([
      "Hi " + (opts.clientName || "there") + ",", "", intro, "", platformName, "", bullets, next, "",
      "Let me know with any questions, you know I'm always here.", "", "Best,", "Zachary",
    ].join("\n"));
  }

  const next = steps.length ? "\n\n" + steps.map((s) => "- " + s).join("\n") : "";
  return scrubDashes([
    "Hey there, got some more patch notes for you this " + (stats.rangeDays === 7 ? "week" : "period") + " to see how things are going!",
    "", bullets, next, "",
    "Great progress, hope you're doing well! Let me know as always with any questions!",
  ].join("\n"));
}

/* ============================================================
   WIRING: connecting the page to everything above
   ============================================================ */

function activeValue(groupId) {
  return document.querySelector("#" + groupId + " .toggle.active").dataset.value;
}

for (const groupId of ["platformGroup", "rangeGroup", "outputGroup"]) {
  el(groupId).addEventListener("click", (e) => {
    const btn = e.target.closest(".toggle");
    if (!btn) return;
    el(groupId).querySelectorAll(".toggle").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
  });
}

fileInput.addEventListener("change", () => handleFile(fileInput.files[0]));
dropzone.addEventListener("dragover", (e) => { e.preventDefault(); dropzone.classList.add("dragover"); });
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("dragover");
  handleFile(e.dataTransfer.files[0]);
});

function handleFile(file) {
  if (!file) return;
  if (/\.xlsx?$/i.test(file.name)) {
    showFileStatus("That's an Excel file. Go back and choose the .csv option when you download the report, then try again.", false);
    return;
  }
  if (!/\.csv$/i.test(file.name)) {
    showFileStatus("\"" + file.name + "\" is not a CSV file. Export the report as CSV and try again.", false);
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    try {
      csvRows = parseCSV(reader.result);
      lastStats = null;
      showFileStatus("Loaded \"" + file.name + "\", " + csvRows.length.toLocaleString() + " rows found. Ready when you are.", true);
      generateBtn.disabled = false;
    } catch (err) {
      csvRows = null;
      showFileStatus("I couldn't read that file: " + err.message, false);
      generateBtn.disabled = true;
    }
  };
  reader.readAsText(file);
}

function showFileStatus(msg, ok) {
  fileStatus.hidden = false;
  fileStatus.textContent = msg;
  fileStatus.className = "file-status " + (ok ? "ok" : "err");
}

generateBtn.addEventListener("click", () => runReport(true));
regenBtn.addEventListener("click", () => runReport(false));

async function runReport(reanalyze) {
  genNote.hidden = true;
  generateBtn.disabled = true;
  regenBtn.disabled = true;
  const originalLabel = generateBtn.textContent;

  try {
    if (reanalyze || !lastStats) {
      lastStats = analyze(csvRows, parseInt(activeValue("rangeGroup"), 10));
    }
    renderStats(lastStats);

    const opts = {
      platform: activeValue("platformGroup"),
      outputType: activeValue("outputGroup"),
      clientName: el("clientName").value.trim(),
      nextSteps: el("nextSteps").value,
      extraNotes: el("extraNotes").value,
      useEmojis: el("useEmojis").checked,
    };

    let report, usedAI = false;
    if (getKey()) {
      generateBtn.textContent = "Writing your report...";
      try {
        report = await generateWithGemini(lastStats, opts);
        usedAI = true;
      } catch (aiErr) {
        report = generateWithTemplates(lastStats, opts);
        showGenNote(aiErr.message + " I used the backup writer instead, so this one is still ready to send.");
      }
    } else {
      report = generateWithTemplates(lastStats, opts);
    }

    outputPlaceholder.hidden = true;
    outputText.hidden = false;
    outputText.value = report;
    copyBtn.hidden = false;
    regenBtn.hidden = false;
    regenBtn.textContent = usedAI ? "Write it again" : "Reword it";
    updateCharCount();
  } catch (err) {
    showGenNote(err.message);
  } finally {
    generateBtn.disabled = false;
    regenBtn.disabled = false;
    generateBtn.textContent = originalLabel;
  }
}

function showGenNote(msg) {
  genNote.hidden = false;
  genNote.textContent = msg;
}

function renderStats(stats) {
  const { current: c, previous: p } = stats;
  const cards = [
    { label: "Spend", value: money(c.spend), now: c.spend, before: p && p.spend },
    { label: "Clicks", value: whole(c.clicks), now: c.clicks, before: p && p.clicks },
    { label: "Impressions", value: whole(c.impressions), now: c.impressions, before: p && p.impressions },
    { label: "Leads", value: whole(c.conversions), now: c.conversions, before: p && p.conversions },
    { label: "Cost / Lead", value: c.cpl > 0 ? money(c.cpl) : "n/a", now: c.cpl, before: p && p.cpl, lowerIsBetter: true },
    { label: "CTR", value: c.impressions > 0 ? pct1(c.ctr) : "n/a", now: c.ctr, before: p && p.ctr },
  ];
  statsStrip.hidden = false;
  statsStrip.innerHTML =
    '<div class="range-label">' + stats.dateLabel + "</div>" +
    cards.map((card) => {
      let deltaHtml = "";
      if (card.before) {
        const d = pctChange(card.now, card.before);
        if (d != null && Math.abs(d) >= 1) {
          const good = card.lowerIsBetter ? d < 0 : d > 0;
          deltaHtml = '<div class="delta ' + (good ? "up" : "down") + '">' +
            (d > 0 ? "▲" : "▼") + " " + Math.abs(Math.round(d)) + "% vs prev.</div>";
        } else if (d != null) {
          deltaHtml = '<div class="delta flat">about flat vs prev.</div>';
        }
      }
      return '<div class="stat-card"><div class="label">' + card.label +
             '</div><div class="value">' + card.value + "</div>" + deltaHtml + "</div>";
    }).join("");
}

copyBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(outputText.value);
  } catch (e) {
    outputText.select();
    document.execCommand("copy");
  }
  const original = copyBtn.textContent;
  copyBtn.textContent = "Copied!";
  setTimeout(() => (copyBtn.textContent = original), 1600);
});

outputText.addEventListener("input", updateCharCount);
function updateCharCount() {
  charCount.hidden = false;
  const len = outputText.value.length;
  charCount.textContent = len.toLocaleString() + " characters" +
    (activeValue("outputGroup") === "sms"
      ? " (about " + Math.ceil(len / 160) + " SMS segment" + (len > 160 ? "s" : "") + ")"
      : "");
}

/* start up */
loadSavedKey();
