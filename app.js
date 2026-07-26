/* ============================================================
   Maximus Client Reporter - the "brain"
   ------------------------------------------------------------
   Plain-English map of this file:

   PART 0  YOUR SETTINGS      API key, model choice, and your own
                              writing samples, all stored in this
                              browser only
   PART 1  READING A CSV      opens the CSV, skips Google's junk
                              header rows, finds the real columns
   PART 2  UNDERSTANDING IT   works out which column is spend,
                              clicks, impressions, leads, dates
   PART 3  DOING THE MATH     totals for your chosen period, plus
                              the period right before it, so we can
                              honestly say "up 33% vs last week"
   PART 4  TYPED IN NUMBERS   the same shape of totals, but built
                              from numbers you type instead of a file
   PART 5  WRITING IT         sends the numbers plus your writing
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
const writerNote = el("writerNote");
const apiKeyInput = el("apiKey");
const saveKeyBtn = el("saveKeyBtn");
const clearKeyBtn = el("clearKeyBtn");
const keyStatus = el("keyStatus");
const modelSelect = el("modelSelect");
const writerBadge = el("writerBadge");
const voiceSamples = el("voiceSamples");
const saveVoiceBtn = el("saveVoiceBtn");
const clearVoiceBtn = el("clearVoiceBtn");
const voiceStatus = el("voiceStatus");

/* things the app remembers while you use it */
let csvRows = null;
let lastSections = null;

/* ============================================================
   PART 0: SETTINGS (all stay in your browser only)
   ============================================================ */

const KEY_STORE = "maximus_gemini_key";
const MODEL_STORE = "maximus_gemini_model";
const VOICE_STORE = "maximus_voice_samples";

function loadSettings() {
  const saved = localStorage.getItem(KEY_STORE);
  if (saved) {
    apiKeyInput.value = saved;
    setKeyStatus("Key saved in this browser. AI writing is on.", true);
  } else {
    setKeyStatus("No key saved yet. The backup writer will be used.", false);
  }

  const savedModel = localStorage.getItem(MODEL_STORE);
  if (savedModel) {
    /* only restore it if that model is still in the dropdown */
    const exists = Array.from(modelSelect.options).some((o) => o.value === savedModel);
    if (exists) modelSelect.value = savedModel;
  }

  const savedVoice = localStorage.getItem(VOICE_STORE);
  if (savedVoice) {
    voiceSamples.value = savedVoice;
    setVoiceStatus("Your own samples are saved and in use.", true);
  }

  updateWriterBadge();
}

function setKeyStatus(msg, ok) {
  keyStatus.textContent = msg;
  keyStatus.className = "key-status " + (ok ? "ok" : "warn");
}

function setVoiceStatus(msg, ok) {
  voiceStatus.textContent = msg;
  voiceStatus.className = "key-status " + (ok ? "ok" : "warn");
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

saveVoiceBtn.addEventListener("click", () => {
  const val = voiceSamples.value.trim();
  if (!val) {
    localStorage.removeItem(VOICE_STORE);
    setVoiceStatus("Nothing pasted, so the built in samples are being used.", false);
    return;
  }
  localStorage.setItem(VOICE_STORE, val);
  setVoiceStatus("Saved. The AI will study these on top of the built in samples.", true);
});

clearVoiceBtn.addEventListener("click", () => {
  localStorage.removeItem(VOICE_STORE);
  voiceSamples.value = "";
  setVoiceStatus("Cleared. Back to the built in samples.", false);
});

function getKey() {
  return (localStorage.getItem(KEY_STORE) || "").trim();
}

function getCustomVoice() {
  return (localStorage.getItem(VOICE_STORE) || "").trim();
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
   PART 1: READING A CSV FILE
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

/* The forgiving version, for numbers you type by hand. Understands
   "1.97K", "$41.98", "3,132" and treats an empty box as "not given"
   rather than as zero, which matters because zero leads is a real
   and meaningful number. */
function toNumberLoose(str) {
  if (str == null) return null;
  const s = String(str).trim();
  if (s === "") return null;
  let mult = 1;
  if (/k\s*$/i.test(s)) mult = 1000;
  else if (/m\s*$/i.test(s)) mult = 1000000;
  const n = parseFloat(s.replace(/[^0-9.\-]/g, ""));
  if (isNaN(n)) return null;
  return n * mult;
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
   PART 3: DOING THE MATH (from a CSV)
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
  if (cols.conversions == null) missing.push("leads or conversions");

  return { current, previous, hasDates, rangeDays, dateLabel, missing };
}

/* percent change between two numbers */
function pctChange(now, before) {
  if (!before) return null;
  return ((now - before) / before) * 100;
}

/* ============================================================
   PART 4: THE SAME TOTALS, BUILT FROM NUMBERS YOU TYPE IN
   ============================================================ */

/* Takes four raw numbers (any of which may be null, meaning "not
   given") and works out the rates that follow from them. The result
   has exactly the same shape as the CSV version above, so everything
   downstream treats typed numbers and file numbers identically. */
function shapeTotals(o, days) {
  const spend = o.spend || 0;
  const clicks = o.clicks || 0;
  const impressions = o.impressions || 0;
  const conversions = o.conversions || 0;
  return {
    spend, clicks, impressions, conversions,
    ctr: impressions > 0 && clicks > 0 ? (clicks / impressions) * 100 : 0,
    /* If you typed a CPC in, that wins. Meta reports cost per LINK click while
       we only know link clicks, so its own figure is the trustworthy one. */
    cpc: o.cpc != null ? o.cpc : (clicks > 0 ? spend / clicks : 0),
    cpl: conversions > 0 ? spend / conversions : 0,
    days,
  };
}

function statsFromTypedNumbers(cur, prev, rangeDays) {
  const anyPrev = ["spend", "clicks", "impressions", "conversions", "cpc"]
    .some((k) => prev[k] != null);

  const missing = [];
  if (cur.spend == null) missing.push("spend");
  if (cur.clicks == null) missing.push("clicks");
  if (cur.impressions == null) missing.push("impressions");
  if (cur.conversions == null) missing.push("leads or conversions");

  return {
    current: shapeTotals(cur, rangeDays),
    previous: anyPrev ? shapeTotals(prev, rangeDays) : null,
    hasDates: false,
    typedIn: true,
    rangeDays,
    dateLabel: "the last " + rangeDays + " days",
    missing,
  };
}

/* Reads one platform block on the page into a stats object */
function readPlatformBlock(prefix, rangeDays) {
  const grab = (id) => toNumberLoose(el(id).value);
  const cur = {
    spend: grab(prefix + "Spend"),
    clicks: grab(prefix + "Clicks"),
    impressions: grab(prefix + "Impr"),
    conversions: grab(prefix + "Conv"),
    cpc: grab(prefix + "Cpc"),
  };
  const prev = {
    spend: grab(prefix + "pSpend"),
    clicks: grab(prefix + "pClicks"),
    impressions: grab(prefix + "pImpr"),
    conversions: grab(prefix + "pConv"),
    cpc: grab(prefix + "pCpc"),
  };
  const empty = Object.values(cur).every((v) => v == null);
  return empty ? null : statsFromTypedNumbers(cur, prev, rangeDays);
}

/* ============================================================
   PART 5: WRITING THE REPORT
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

/* Does this section have a real, meaningful zero for leads? */
function hasRealZeroLeads(stats) {
  return stats.current.conversions === 0 &&
         stats.current.clicks > 0 &&
         !stats.missing.some((m) => /lead|conversion/i.test(m));
}

/* ------------------------------------------------------------
   THE DASH SCRUBBER
   You never want em dashes or en dashes in client messages,
   because they read as AI-written. Gemini is told not to use
   them, and this cleans up any that slip through anyway.
   ------------------------------------------------------------ */
function scrubDashes(text) {
  return text
    .replace(/\s*[—–]\s*/g, ", ")   // dash between words becomes a comma
    .replace(/,\s*,/g, ",")                   // tidy any doubled commas
    .replace(/,\s*\./g, ".")                  // tidy ", ." into "."
    .replace(/\s+,/g, ",")                    // no space before a comma
    .replace(/[‘’]/g, "'")          // curly quotes to straight
    .replace(/[“”]/g, '"')
    .replace(/^\s*\*\s+/gm, "- ")             // stray asterisk bullets become dashes
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\n\n(Zachary\.?)\s*$/i, "\n$1") // keep "Best," and "Zachary" together
    .trim();
}

/* ------------------------------------------------------------
   TURNING THE WRITING INTO FORMATTED TEXT

   Both writers produce plain text using three simple markers:
     ## Google Ads:     a section heading
     - some bullet      a bullet point
     **$0.19**          the only thing that gets bolded

   This turns those into real formatting, so the section titles come
   out bold, the bullets sit indented underneath, and pasting into
   Gmail keeps all of it. Email spacing is tight (bullets stacked
   right under each other) while text messages stay airy, because
   that reads better on a phone.
   ------------------------------------------------------------ */
function renderHtml(text, isEmail) {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");

  const listClass = isEmail ? "tight" : "loose";
  let html = "", inList = false;
  const closeList = () => { if (inList) { html += "</ul>"; inList = false; } };

  for (const raw of text.split("\n")) {
    const line = raw.trim();
    /* A blank line between two bullets must NOT split them into two
       separate lists, otherwise the spacing goes haywire on paste.
       Only a real non-bullet line ends a list. */
    if (!line) continue;

    if (/^-\s+/.test(line)) {
      if (!inList) { html += '<ul class="' + listClass + '">'; inList = true; }
      html += "<li>" + inline(line.replace(/^-\s+/, "")) + "</li>";
      continue;
    }

    closeList();
    if (/^#{1,4}\s+/.test(line)) {
      const title = line.replace(/^#{1,4}\s+/, "").replace(/\*\*/g, "");
      html += '<p class="sec-head"><strong>' + esc(title) + "</strong></p>";
    } else {
      html += "<p>" + inline(line) + "</p>";
    }
  }
  closeList();
  return html;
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
  const gone = (word) => stats.missing.some((m) => m.indexOf(word) !== -1);

  const withChange = (label, nowStr, nowVal, prevVal, prevStr) => {
    if (!p || !prevVal) { lines.push(label + ": " + nowStr); return; }
    const d = pctChange(nowVal, prevVal);
    lines.push(
      label + ": " + nowStr + " (previous period: " + prevStr +
      ", change " + (d >= 0 ? "+" : "") + Math.round(d * 10) / 10 + "%)"
    );
  };

  if (!gone("spend")) {
    withChange("Spend", money(c.spend), c.spend, p && p.spend, p ? money(p.spend) : "");
  }
  if (!gone("clicks")) {
    withChange("Clicks", whole(c.clicks), c.clicks, p && p.clicks, p ? whole(p.clicks) : "");
  }
  if (!gone("impressions")) {
    withChange("Impressions (times the ads were shown)", whole(c.impressions), c.impressions, p && p.impressions, p ? whole(p.impressions) : "");
  }

  if (!gone("leads")) {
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
  }

  if (c.impressions > 0 && c.clicks > 0) {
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
   so it copies the rhythm, honesty and phrasing. The section
   dividers in his originals used long dashes, which have been
   swapped for plain hyphens here so the AI never sees one.
   ------------------------------------------------------------ */
const VOICE_PROMPT = `You are ghostwriting a client update as Zachary Maximus, who runs MaxMarket, a small digital marketing agency doing Google Ads, Meta Ads, SEO and websites for local businesses like realtors, contractors and pet containment companies. You are writing to a non-technical small business owner.

ABSOLUTE RULES, IN ORDER OF IMPORTANCE:
1. NEVER use an em dash or an en dash. Not once, anywhere. Use commas, periods, or parentheses instead. This is the single most important rule and breaking it ruins the message.
2. Never invent, guess or estimate a number. Use ONLY the numbers in the DATA blocks. If a metric is missing or listed as not available, either say so honestly or leave it out entirely. Never state a percentage that is not in a DATA block.
3. Never use these words: leverage, synergy, utilize, robust, delve, landscape, testament, elevate, unlock, game changer, seamless, cutting edge, in today's world.
4. Never open with "I hope this email finds you well" or similar filler.
5. FORMATTING. Use exactly these three markers and nothing else:
   - Section headings go on their own line as "## Google Ads:" (two hashes, the name, then a colon). Every section heading ends with a colon.
   - Bullets start with "- " at the start of the line.
   - Bold is **like this**, and it is RATIONED. Bold at most 3 short fragments in the entire message, and only the genuinely good news, for example **down to $0.19** or **up 44%**. Bold the few words carrying the good number, never a whole sentence, never a heading, never bad news. If nothing is clearly good, bold nothing at all.
   Do not use any other markdown. No tables, no numbered lists, no italics, no code marks.

HOW ZACHARY WRITES. Study these real messages he has sent:

REAL TEXT MESSAGE 1:
"Alright sir here are the change notes for this past week!

---WEBSITE CHANGES---

- changed the about us text (something chloe wanted)
- Coded + sign buttons on the website to make the sub-pages collapsible
- fixed a 404 error page when clicking on "other products"
- massive overhaul of the comparison subpage; coded another table from scratch, adding halo and other specifics, along with a total restructure of that subpage
- Updated to the right number under Roanoke location
- Added Roanoke location to "locations"
- Updated Staunton number to the current number
- Complete restructure of the footer area; more minimalist and legal requirement made smaller.

+++ So here is our ad breakdown over the past week +++:

- so we're getting some good traction this month! in the past 30 days, conversions are up 33% and cost per conversion down by 21% over the past month of June.
- Our conversions doubled compared to the previous week. Awesome!
- There's a significant drop in lead cost. It's $79.76 compared to $141.79 last week. This is great, that equals to around a 44% reduction.
- Our spend increased slightly this week (5%), but that's only because of Halo and Invisible increasing their bids for the July quarter.
- Mobile were 100% of our conversions this past week, that's why I really am doing some structural changes to the website to make it more user-friendly.
- The 3 new search terms added last week contributed to every single conversion in those 7 days. that's a really good sign
- Halo and Invisible are holding a vast majority of the impression share (halo - 57%, Invisible - 53%). However, we are holding 32%. That's an insane amount compared to these triple-A corporations!
- Those household-income bid adjustments & the negative keyword cleanups that were made last week did wonders. It's refining our traffic quality by an insane amount, actually really quickly.

Overall a really really good week of scaled progress. And I totally understand, this past weekend was a busy one for sure. I just now saw your Venmo, I appreciate that! And also let me know as always with any questions!"

REAL TEXT MESSAGE 2:
"Hey there, got some more patch notes for you this week to see how things are going!

- So over the past month, we've gotten a 57% increase in conversion volume compared to last month. 👍
- Our CPC (cost per conversion) has also gotten tons better, with a decrease of 37.52% ($126.44). Also for the past 30 days.

- We've gotten a 61% increase in conversion rate compared to last month. 🎯

- my next steps for the next few weeks are going to try and increase our impression share. Halo collar and Invisible are appearing in 53% of the relevant searches. We are 31% of the other (which is still awesome), but we need to get a good foothold of beating their bids locally.

- Our leads did go down this past week, but this was expected since the prior week before that was so high. Our impressions also went down (only by 4%), but again, for the same reason.
Halo and Invisible increased their bid auctions extremely aggressively for this month, so another indicator of why we saw this week go down a bit. Also, I looked at our relevant searches and GPS-integrated solutions are taking over the market. I'm going to shift some of our ads to really highlight the "30 years of experience" and other pro's of DogGuard in our headlines to help differentiate us from them.

- Our overall spend went down (good) by an insignificant amount, but great for hovering around the $300 range.

---website notes---

- fixed the locations on mobile again (weren't expanding after the change).

- on the sandbox draft site I'm trying out different animations for the homepage logo for a request chloe wanted

great progress sir, hope you doing well!"

REAL EMAIL (note how he gives each platform its own headed section):
"Hi Katie,

I got the weekly data back and both platforms are really becoming more efficient. We're pulling in higher quality engagement like we talked about, and the budget is stabilizing. However, we still haven't turned any clicks into actual leads yet. Here's exactly where we stand:

Google Ads

- CTR jumped to 3.17%, a massive increase from last week's 1.8%.
- Impressions dropped to 882 (from 1.22K), but clicks increased to 28. The algorithm is weeding out window shoppers and finding higher intent traffic, but 28 clicks a week is still a very slow burn.
- We spent $22.68 this week. Pacing is much more optimized compared to last week's under spending, keeping us right on track for the target budget.

Meta Retargeting

- Spend decreased to $34.81, yet impressions increased to 3,036 views.
- Total engagement rose to 204 clicks this week.
- Website leads are currently at 0. Since this is a retargeting campaign, these 204 clicks are from local people who already know your brand. The fact that nobody has reached out yet means there's a disconnect between the ads and the website experience that's stopping them. I'm implementing this weeks changes later today:

What I'm Tweaking

- Conversion Optimization: This is my top priority. I'm going in the back end of the WordPress site to audit the lead forms and click to call buttons, especially on mobile, to ensure nothing's broken and the process is completely frictionless. I added those tracking pixels and verified them when I created them, but I'm going to give it another test just to be 100% sure the data isn't being lost.
- Copy Updates & Ad Variations: Swapping out underperforming headlines with sharper variations like "Shenandoah Valley Land Experts" and "40+ Years Local Real Estate Experience" to the Ad sets so we can heavily push your agricultural and commercial edge and give people a stronger reason to reach out.
- Keyword Recommendations: I'm going to inject more / different high intent terms around farm, land, and estate brokerage, and then go ahead and run a negative keyword sweep to block irrelevant searches and save your budget.
- Advertiser Verification: Starting the process to display the McClure Realty logo natively in Google search results to build immediate trust.

Let me know if you have any questions on this. After all of my digging I'm starting to think it's the actual media we're using that's the issue. On paper, these really aren't bad stats at all and actually above average for a retargeting data aggregator, but there's some sort of detachment going on once these people see you again in their feed.

Either way, the campaigns are doing the initial job we wanted them to perfectly, I was just now shifting the focus to actual conversions since the stats allowed room for it. Rest assured though Katie, I'm focused on getting these clicks to actually start talking to us.

Best,
Zachary"

VOICE NOTES:
- Warm, direct, a bit casual. Sounds like a real person typing quickly, not a polished agency template.
- Uses "- " dash bullets. States a number, then immediately explains what it MEANS for the business owner in everyday words.
- When a report covers more than one platform, each platform gets its own plain heading line, then its own bullets underneath.
- Radically honest when numbers are bad. He says the bad thing plainly, then says exactly what he is doing about it. Never spins a bad week as good.
- Occasional genuine enthusiasm: "Awesome!", "That's a really good sign", "insane amount", "tons better".
- Translates jargon inline the first time, for example "CTR (click-through rate)".
- Emails end with a reassurance line and then "Best," on its own line and "Zachary" on the next.
- Texts are shorter and looser, may use one or two light emojis like 👍 or 🎯 on genuinely good news, and end casually, for example "great progress, hope you doing well!" or "let me know as always with any questions!".`;

/* Adds any samples you pasted into Settings on top of the built in ones */
function getVoicePrompt() {
  const custom = getCustomVoice();
  if (!custom) return VOICE_PROMPT;
  return VOICE_PROMPT +
    "\n\nADDITIONAL REAL MESSAGES FROM ZACHARY. These were added by him personally, so weight them at least as heavily as the samples above:\n\n" +
    custom;
}

/* Builds the specific instruction for this one report */
function buildUserPrompt(sections, opts) {
  const period = periodWord(opts.rangeDays);
  const isEmail = opts.outputType === "email";
  const multi = sections.length > 1;

  const listOf = (raw) => (raw || "")
    .split("\n").map((s) => s.trim().replace(/^[-*•]\s*/, "")).filter(Boolean);

  const steps = listOf(opts.nextSteps);
  const web = listOf(opts.websiteChanges);

  let out = "Write a " + (isEmail ? "client EMAIL report" : "client TEXT MESSAGE update") + ".\n\n";
  out += "CLIENT NAME: " + (opts.clientName || "the client") + "\n";
  out += "PERIOD: the " + period + "\n";
  out += "PLATFORMS COVERED: " + sections.map((s) => s.label).join(" and ") + "\n";

  for (const sec of sections) {
    out += "\n=== " + sec.label + " ===\n";
    out += "Period covered: " + sec.stats.dateLabel + "\n";
    out += sec.stats.previous
      ? "There IS a previous period to compare against, so comparison lines are allowed for this platform.\n"
      : "There is NO previous period for this platform, so do NOT make any comparison claims like 'up from last week' about it.\n";
    out += "DATA (the only numbers you may use for this platform):\n" + buildDataBlock(sec.stats) + "\n";
    if (sec.stats.missing.length) {
      out += "NOT AVAILABLE for this platform, so do not mention: " + sec.stats.missing.join(", ") + ".\n";
    }
    if (hasRealZeroLeads(sec.stats)) {
      out += "IMPORTANT: there were ZERO leads on this platform this period. Be honest about that the way Zachary is, then say what is being checked next.\n";
    }
  }

  if (multi) {
    out += "\nGive each platform its own \"## Name:\" heading and its own bullets, the way Zachary does in the real email above. Do not merge the two platforms' numbers together, and never add them up into a combined total.\n";
  }

  if (web.length) {
    out += "\nWEBSITE CHANGES MADE THIS PERIOD (give these their own section, expanded into his voice):\n" +
           web.map((s) => "- " + s).join("\n") + "\n";
  }
  if (steps.length) {
    out += "\nWHAT ZACHARY IS WORKING ON NEXT (give these their own section, expanded into his voice):\n" +
           steps.map((s) => "- " + s).join("\n") + "\n";
  }
  if (opts.extraNotes && opts.extraNotes.trim()) {
    out += "\nEXTRA CONTEXT FROM ZACHARY (weave this in naturally, and you MAY quote any numbers he gives here):\n" + opts.extraNotes.trim() + "\n";
  }

  out += "\nFORMAT:\n";
  if (isEmail) {
    out += "Start with a greeting line to " + (opts.clientName || "the client") + ". Then a short intro sentence or two setting up how the period went. Then each platform as its own \"## Name:\" heading with dash bullets underneath, each bullet explained in plain English. ";
    out += web.length ? "Then a \"## Website Updates:\" section. " : "";
    out += steps.length ? "Then a \"## What I'm Tweaking:\" section for what is coming next. " : "";
    out += "Then a closing reassurance line, then 'Best,' on its own line and 'Zachary' on the line after.\n";
    out += "Length: roughly " + (multi ? "220 to 350" : "150 to 250") + " words.\n";
    out += "Do not use emojis in an email.\n";
  } else {
    out += "Casual opener like his real texts. Then a \"## Name:\" heading per platform with dash bullets underneath, shorter and punchier than the email version. Then a warm one line sign off.\n";
    out += "Length: roughly " + (multi ? "130 to 220" : "90 to 160") + " words. Keep it tight, this is a text message.\n";
    out += opts.useEmojis
      ? "EMOJIS: this is a text, so put one or two in. Land them at the END of the bullet carrying the best news, the way he uses 👍 and 🎯 in his real texts. One or two in the whole message, never more, and never on bad news. If literally every number is bad, use none.\n"
      : "Do not use any emojis.\n";
  }
  out += "\nThis is report number " + (opts.attempt || 1) + " of this period's data. ";
  out += "Word it fresh. Do not reuse the sentence shapes from any previous attempt, vary which number you open with and how you phrase each explanation, while keeping every figure identical.\n";
  out += "\nOutput ONLY the message itself, ready to paste and send. No subject line, no preamble, no explanation of what you wrote. And remember rule 1: absolutely no em dashes or en dashes.";
  return out;
}

/* ------------------------------------------------------------
   CALLING GEMINI
   ------------------------------------------------------------ */
async function generateWithGemini(sections, opts) {
  const key = getKey();
  const model = modelSelect.value;

  const body = {
    systemInstruction: { parts: [{ text: getVoicePrompt() }] },
    contents: [{ role: "user", parts: [{ text: buildUserPrompt(sections, opts) }] }],
    generationConfig: {
      temperature: 1.15,      // higher means more variety between reports
      topP: 0.95,
      maxOutputTokens: 4000,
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
    if (res.status === 400 && /API key not valid/i.test(msg)) {
      throw new Error("Google says that API key is not valid. Open Settings, paste it again (watch for extra spaces), and hit Save key.");
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error("Google rejected that API key. Open Settings, paste the key again and hit Save key. If it still fails, create a fresh key at aistudio.google.com/apikey.");
    }
    if (res.status === 429) {
      throw new Error("Google says you have hit the free rate limit for now. Wait a minute and try again, or pick a lighter model in Settings.");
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
  const gone = (word) => stats.missing.some((m) => m.indexOf(word) !== -1);
  const lines = [];

  if (!gone("impressions") && c.impressions > 0) {
    const ctrDelta = p ? pctChange(c.ctr, p.ctr) : null;
    if (ctrDelta != null && ctrDelta > 15) {
      lines.push({ text: pick([
        "CTR jumped to **" + pct1(c.ctr) + "**, a big increase from " + prevPeriod + "'s " + pct1(p.ctr) + ".",
        "Our click-through rate climbed to **" + pct1(c.ctr) + "**, up from " + pct1(p.ctr) + " " + prevPeriod + ". People are responding to the ads.",
        "CTR (the share of people who see the ad and actually click) is **up to " + pct1(c.ctr) + "** from " + pct1(p.ctr) + ". That's the creative doing its job.",
      ]), emoji: "🎯" });
    } else if (ctrDelta != null && ctrDelta < -15) {
      lines.push(pick([
        "CTR dipped to " + pct1(c.ctr) + " from " + pct1(p.ctr) + " " + prevPeriod + ". I'm keeping an eye on it, this usually evens out as the algorithm re-learns.",
        "Click-through rate came down to " + pct1(c.ctr) + " (was " + pct1(p.ctr) + "). Not alarming on its own, but I'm watching it.",
      ]));
    } else if (c.clicks > 0) {
      lines.push(pick([
        "Click-through rate is sitting at " + pct1(c.ctr) + " for the " + period + ".",
        "CTR is holding steady around " + pct1(c.ctr) + " this " + period + ".",
      ]));
    }

    const impDelta = p ? pctChange(c.impressions, p.impressions) : null;
    const clickDelta = p ? pctChange(c.clicks, p.clicks) : null;
    if (impDelta != null && impDelta < -10 && clickDelta != null && clickDelta > 0) {
      lines.push("Impressions dropped to " + whole(c.impressions) + " (from " + whole(p.impressions) + "), but clicks increased to **" + whole(c.clicks) + "**. The algorithm is weeding out window shoppers and finding higher intent traffic.");
    } else {
      lines.push(pick([
        "The ads were seen " + whole(c.impressions) + " times this " + period + ", bringing in " + whole(c.clicks) + " clicks.",
        "We put the ads in front of people " + whole(c.impressions) + " times this " + period + " and pulled " + whole(c.clicks) + " clicks out of it.",
        whole(c.impressions) + " impressions this " + period + " turning into " + whole(c.clicks) + " clicks.",
      ]));
    }
  } else if (!gone("clicks") && c.clicks > 0) {
    lines.push("We brought in " + whole(c.clicks) + " clicks over the " + period + ".");
  }

  if (!gone("spend") && c.spend > 0) {
    const spendDelta = p ? pctChange(c.spend, p.spend) : null;
    if (spendDelta != null && Math.abs(spendDelta) < 8) {
      lines.push("We spent " + money(c.spend) + " this " + period + ". Pacing is nice and steady, keeping us right on track for the target budget.");
    } else if (spendDelta != null && spendDelta > 40) {
      lines.push("Our spend is up a good bit this " + period + " (" + Math.round(spendDelta) + "%) at " + money(c.spend) + ". That is the campaign finally getting the volume it needs, and the cost per lead is what I am watching to make sure it stays worth it.");
    } else if (spendDelta != null && spendDelta > 0) {
      lines.push("Our spend increased slightly this " + period + " (" + Math.round(spendDelta) + "%) at " + money(c.spend) + ", which is usually competitors raising their bids. We keep pace so we don't lose ground.");
    } else if (spendDelta != null) {
      lines.push(pick([
        "Our overall spend went down (good) to " + money(c.spend) + ", around **" + Math.abs(Math.round(spendDelta)) + "% less** than " + prevPeriod + ".",
        "Spend came down to " + money(c.spend) + " this " + period + ", about **" + Math.abs(Math.round(spendDelta)) + "% cheaper** than " + prevPeriod + " for the same work.",
      ]));
    } else {
      lines.push("Total spend for the " + period + " was " + money(c.spend) + ".");
    }
  }

  if (!gone("leads")) {
    if (c.conversions > 0) {
      const convDelta = p ? pctChange(c.conversions, p.conversions) : null;
      if (p && p.conversions === 0) {
        lines.push({ text: "We landed " + whole(c.conversions) + " lead" + (c.conversions === 1 ? "" : "s") + " this " + period + ", up from zero " + prevPeriod + ". That's the turn we were waiting for.", emoji: "🎯" });
      } else if (convDelta != null && convDelta >= 90) {
        lines.push({ text: "Our conversions **" + (convDelta <= 110 ? "doubled" : "jumped " + Math.round(convDelta) + "%") + "** compared to " + prevPeriod + ", " + whole(c.conversions) + " total. Awesome!", emoji: "🎯" });
      } else if (convDelta != null && convDelta > 0) {
        lines.push({ text: "Conversions are **up " + Math.round(convDelta) + "%** over " + prevPeriod + ", " + whole(c.conversions) + " total for the " + period + ". That's a really good sign.", emoji: "👍" });
      } else if (convDelta != null && convDelta < 0) {
        lines.push("Our leads did go down this " + period + " (" + whole(c.conversions) + " total), but some pullback is normal after a strong stretch. The longer trend is what matters.");
      } else {
        lines.push({ text: "We landed " + whole(c.conversions) + " lead" + (c.conversions === 1 ? "" : "s") + " this " + period + ".", emoji: "👍" });
      }

      if (c.cpl > 0) {
        const cplDelta = p && p.cpl > 0 ? pctChange(c.cpl, p.cpl) : null;
        if (cplDelta != null && cplDelta < -10) {
          lines.push({ text: "There's a significant drop in lead cost. It's **" + money(c.cpl) + "** compared to " + money(p.cpl) + " " + prevPeriod + ", that equals around a **" + Math.abs(Math.round(cplDelta)) + "% reduction**.", emoji: "👍" });
        } else if (cplDelta != null && cplDelta > 10) {
          lines.push("Cost per lead came in at " + money(c.cpl) + ", up from " + money(p.cpl) + ". I'm making adjustments to bring that back down.");
        } else {
          lines.push("Each lead is costing us about " + money(c.cpl) + " right now.");
        }
      }
    } else if (c.clicks > 0) {
      lines.push("Leads are sitting at 0 for this " + period + ". The clicks are coming in, so the ads are doing their job. My focus now is making sure nothing between the click and the contact form is causing drop off.");
    }
  }

  if (c.cpc > 0) {
    const cpcDelta = p && p.cpc > 0 ? pctChange(c.cpc, p.cpc) : null;
    if (cpcDelta != null && cpcDelta < -10) {
      lines.push({ text: pick([
        "Our cost per click has also gotten tons better, **" + money(c.cpc) + "** now, a decrease of **" + Math.abs(Math.round(cpcDelta)) + "%**.",
        "CPC (what we pay for each click) dropped to **" + money(c.cpc) + "** from " + money(p.cpc) + ". We're buying the same traffic cheaper.",
      ]), emoji: "👍" });
    } else if (cpcDelta != null && cpcDelta > 10) {
      lines.push("Cost per click crept up to " + money(c.cpc) + " from " + money(p.cpc) + " " + prevPeriod + ", which is the auction getting more competitive. I'm watching the bids on it.");
    } else {
      lines.push(pick([
        "Each click is running us about " + money(c.cpc) + " right now.",
        "CPC (what we pay per click) is sitting at " + money(c.cpc) + " for the " + period + ".",
      ]));
    }
  }
  return lines;
}

function generateWithTemplates(sections, opts) {
  const isEmail = opts.outputType === "email";
  const period = periodWord(opts.rangeDays);

  const listOf = (raw) => (raw || "")
    .split("\n").map((s) => s.trim().replace(/^[-*•]\s*/, "")).filter(Boolean);
  const steps = listOf(opts.nextSteps);
  const web = listOf(opts.websiteChanges);

  /* Emails stack the bullets tight, texts leave them airy. That is
     purely how each one reads best once it lands. */
  const gap = isEmail ? "\n" : "\n\n";

  /* Emojis are a text message thing only, and we only ever place one,
     on whichever bullet carries the best news. */
  let emojiLeft = !isEmail && opts.useEmojis ? 1 : 0;

  const renderSection = (sec) =>
    "## " + sec.label + ":\n" + buildBullets(sec.stats).map((l) => {
      if (typeof l === "string") return "- " + l;
      const useEmoji = emojiLeft > 0 && l.emoji;
      if (useEmoji) emojiLeft--;
      return "- " + l.text + (useEmoji ? " " + l.emoji : "");
    }).join(gap);

  const body = sections.map(renderSection).join("\n\n");
  const anyLeads = sections.some((s) => s.stats.current.conversions > 0);

  if (isEmail) {
    const intro = anyLeads
      ? pick([
          "I got the data back for the " + period + " and there's some good movement here. Here's exactly where we stand:",
          "Pulled the numbers for the " + period + ". A few things moved in the right direction, so here's the full picture:",
        ])
      : pick([
          "I got the data back for the " + period + ". The campaigns are getting more efficient, but I want to be straight with you about where we are:",
          "Got the " + period + " numbers back. Some of this is genuinely improving and some of it isn't there yet, so here it is straight:",
        ]);
    const webPart = web.length ? "\n\n## Website Updates:\n" + web.map((s) => "- " + s).join("\n") : "";
    const nextPart = steps.length ? "\n\n## What I'm Tweaking:\n" + steps.map((s) => "- " + s).join("\n") : "";
    const extra = opts.extraNotes && opts.extraNotes.trim() ? "\n\n" + opts.extraNotes.trim() : "";
    return scrubDashes([
      "Hi " + (opts.clientName || "there") + ",", "", intro, "", body + webPart + nextPart + extra, "",
      pick([
        "Let me know with any questions, you know I'm always here.",
        "Any questions on this, just shout. I'm on it either way.",
      ]), "", "Best,", "Zachary",
    ].join("\n"));
  }

  const webPart = web.length ? "\n\n## Website Notes:\n" + web.map((s) => "- " + s).join(gap) : "";
  const nextPart = steps.length ? "\n\n## Next Up:\n" + steps.map((s) => "- " + s).join(gap) : "";
  const extra = opts.extraNotes && opts.extraNotes.trim() ? "\n\n" + opts.extraNotes.trim() : "";
  return scrubDashes([
    pick([
      "Hey there, got some more patch notes for you this " + (opts.rangeDays === 7 ? "week" : "period") + " to see how things are going!",
      "Alright sir, here are the change notes for this past " + (opts.rangeDays === 7 ? "week" : "period") + "!",
    ]),
    "", body + webPart + nextPart + extra, "",
    pick([
      "Great progress, hope you're doing well! Let me know as always with any questions!",
      "Good stretch overall, hope you doing well! Let me know with any questions as always!",
    ]),
  ].join("\n"));
}

/* ============================================================
   WIRING: connecting the page to everything above
   ============================================================ */

el("settingsToggle").addEventListener("click", () => {
  const d = el("settingsDrawer");
  d.hidden = !d.hidden;
});

function activeValue(groupId) {
  const active = document.querySelector("#" + groupId + " .toggle.active");
  return active ? active.dataset.value : null;
}

for (const groupId of ["sourceGroup", "platformGroup", "rangeGroup", "outputGroup"]) {
  el(groupId).addEventListener("click", (e) => {
    const btn = e.target.closest(".toggle");
    if (!btn) return;
    el(groupId).querySelectorAll(".toggle").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    if (groupId === "sourceGroup") applySourceMode();
  });
}

/* Shows the typed-in boxes or the CSV dropzone, depending on the toggle */
function applySourceMode() {
  const mode = activeValue("sourceGroup");
  el("manualPanel").hidden = mode !== "manual";
  el("csvPanel").hidden = mode !== "csv";
  el("rangeHint").textContent = mode === "manual"
    ? "This just tells the report which period your numbers cover, so it says \"this week\" or \"this past month\" correctly."
    : "This counts back from the newest date inside your CSV, and automatically compares it against the period right before it. So always export at least double the days you want to report on.";
}

/* Grey out a platform's boxes when its checkbox is off */
for (const [box, block] of [["incGoogle", 0], ["incMeta", 1]]) {
  el(box).addEventListener("change", () => {
    const blocks = document.querySelectorAll(".plat-block");
    blocks[block].classList.toggle("off", !el(box).checked);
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
      lastSections = null;
      showFileStatus("Loaded \"" + file.name + "\", " + csvRows.length.toLocaleString() + " rows found. Ready when you are.", true);
    } catch (err) {
      csvRows = null;
      showFileStatus("I couldn't read that file: " + err.message, false);
    }
  };
  reader.readAsText(file);
}

function showFileStatus(msg, ok) {
  fileStatus.hidden = false;
  fileStatus.textContent = msg;
  fileStatus.className = "file-status " + (ok ? "ok" : "err");
}

/* Gathers whatever the current mode gives us into a list of
   {label, stats} sections, which is all the writers need. */
function collectSections(rangeDays) {
  if (activeValue("sourceGroup") === "csv") {
    if (!csvRows) {
      throw new Error("Choose a CSV file first, or switch to \"Type the numbers\" and enter them by hand.");
    }
    const plat = activeValue("platformGroup");
    return [{
      label: plat === "google" ? "Google Ads" : "Meta Ads",
      stats: analyze(csvRows, rangeDays),
    }];
  }

  const sections = [];
  if (el("incGoogle").checked) {
    const stats = readPlatformBlock("g", rangeDays);
    if (stats) sections.push({ label: el("gLabel").value.trim() || "Google Ads", stats });
  }
  if (el("incMeta").checked) {
    const stats = readPlatformBlock("m", rangeDays);
    if (stats) sections.push({ label: el("mLabel").value.trim() || "Meta Retargeting", stats });
  }

  if (!sections.length) {
    throw new Error("Type in at least one number for a ticked platform, for example the spend and the clicks, then hit Generate again.");
  }
  return sections;
}

generateBtn.addEventListener("click", () => runReport(true));
regenBtn.addEventListener("click", () => runReport(false));

/* counts up every time you generate, so the AI knows this is a
   re-write and deliberately words it differently */
let attempt = 0;

async function runReport(refresh) {
  genNote.hidden = true;

  /* put the busy state on whichever button was actually clicked,
     so "Write it again" visibly does something */
  const btn = refresh ? generateBtn : regenBtn;
  const originalLabel = btn.textContent;
  generateBtn.disabled = true;
  regenBtn.disabled = true;

  try {
    const rangeDays = parseInt(activeValue("rangeGroup"), 10);

    if (refresh || !lastSections) {
      lastSections = collectSections(rangeDays);
    }
    renderStats(lastSections);

    attempt++;
    const opts = {
      outputType: activeValue("outputGroup"),
      rangeDays,
      attempt,
      clientName: el("clientName").value.trim(),
      websiteChanges: el("websiteChanges").value,
      nextSteps: el("nextSteps").value,
      extraNotes: el("extraNotes").value,
      useEmojis: el("useEmojis").checked,
    };
    const isEmail = opts.outputType === "email";

    let report, usedAI = false;
    if (getKey()) {
      btn.textContent = refresh ? "Writing..." : "Rewriting...";
      btn.classList.add("busy");
      setWriterNote("Sending your numbers to Gemini (" + modelSelect.value + "). This takes a few seconds.", "busy");
      /* let the browser actually paint that before we block on the network */
      await new Promise((r) => setTimeout(r, 30));
      try {
        report = await generateWithGemini(lastSections, opts);
        usedAI = true;
      } catch (aiErr) {
        report = generateWithTemplates(lastSections, opts);
        showGenNote(aiErr.message);
      }
    } else {
      report = generateWithTemplates(lastSections, opts);
    }

    outputPlaceholder.hidden = true;
    outputText.hidden = false;
    outputText.innerHTML = renderHtml(report, isEmail);
    outputText.classList.toggle("as-email", isEmail);
    copyBtn.hidden = false;
    regenBtn.hidden = false;

    setWriterNote(
      usedAI
        ? "Written fresh by Gemini (" + modelSelect.value + "). Hit \"Write it again\" for a completely different wording of the same numbers."
        : "Written by the built in backup writer, which uses fixed sentences and will sound similar every time. To get real AI writing, open Settings, paste your Gemini API key and hit Save key.",
      usedAI ? "ok" : "warn"
    );
    updateCharCount();
  } catch (err) {
    console.error("Report failed:", err);
    showGenNote(err.message);
  } finally {
    generateBtn.disabled = false;
    regenBtn.disabled = false;
    btn.classList.remove("busy");
    btn.textContent = originalLabel;
  }
}

function showGenNote(msg) {
  genNote.hidden = false;
  genNote.textContent = msg;
}

function setWriterNote(msg, kind) {
  writerNote.hidden = false;
  writerNote.textContent = msg;
  writerNote.className = "writer-note " + kind;
}

function renderStats(sections) {
  const gone = (stats, word) => stats.missing.some((m) => m.indexOf(word) !== -1);
  let html = "";

  for (const sec of sections) {
    const { current: c, previous: p } = sec.stats;
    const cards = [
      { label: "Spend", value: money(c.spend), now: c.spend, before: p && p.spend, skip: gone(sec.stats, "spend") },
      { label: "Clicks", value: whole(c.clicks), now: c.clicks, before: p && p.clicks, skip: gone(sec.stats, "clicks") },
      { label: "Impressions", value: whole(c.impressions), now: c.impressions, before: p && p.impressions, skip: gone(sec.stats, "impressions") },
      { label: "Leads", value: whole(c.conversions), now: c.conversions, before: p && p.conversions, skip: gone(sec.stats, "leads") },
      { label: "Cost / Lead", value: c.cpl > 0 ? money(c.cpl) : "n/a", now: c.cpl, before: p && p.cpl, lowerIsBetter: true, skip: gone(sec.stats, "leads") },
      { label: "CTR", value: c.impressions > 0 && c.clicks > 0 ? pct1(c.ctr) : "n/a", now: c.ctr, before: p && p.ctr },
      { label: "Cost / Click", value: c.cpc > 0 ? money(c.cpc) : "n/a", now: c.cpc, before: p && p.cpc, lowerIsBetter: true },
    ].filter((card) => !card.skip);

    html += '<div class="range-label">' + sec.label + " &middot; " + sec.stats.dateLabel + "</div>";
    html += cards.map((card) => {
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

  statsStrip.hidden = false;
  statsStrip.innerHTML = html;
}

/* Copies BOTH a rich version and a plain version onto the clipboard.
   Gmail and Outlook take the rich one, so the bold headings survive.
   Messages apps take the plain one and get clean text with no symbols. */
copyBtn.addEventListener("click", async () => {
  const html = outputText.innerHTML;
  const plain = outputText.innerText;
  let done = false;

  try {
    if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([plain], { type: "text/plain" }),
        }),
      ]);
      done = true;
    }
  } catch (e) { /* falls through to the simpler ways below */ }

  if (!done) {
    try { await navigator.clipboard.writeText(plain); done = true; } catch (e) {}
  }
  if (!done) {
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(outputText);
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand("copy");
    sel.removeAllRanges();
  }

  const original = copyBtn.textContent;
  copyBtn.textContent = "Copied!";
  setTimeout(() => (copyBtn.textContent = original), 1600);
});

outputText.addEventListener("input", updateCharCount);
function updateCharCount() {
  charCount.hidden = false;
  const len = outputText.innerText.trim().length;
  charCount.textContent = len.toLocaleString() + " characters" +
    (activeValue("outputGroup") === "sms"
      ? " (about " + Math.ceil(len / 160) + " SMS segment" + (len > 160 ? "s" : "") + ")"
      : "");
}

/* start up */
loadSettings();
applySourceMode();
document.querySelectorAll(".plat-block")[1].classList.add("off");
