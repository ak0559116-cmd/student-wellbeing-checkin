// Pure domain logic. No DOM, no storage, and no clock reads unless a date is passed in.
// Everything here is unit-tested in test/logic.test.js.

export const MOODS = ["Rough", "Low", "Okay", "Good", "Great"];

// One hue per mood. Used for the ambient background, mood chips and heatmap cells.
export const MOOD_HUES = [345, 22, 48, 150, 205];

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const MAX_HABITS = 12;
export const MAX_FOCUS_MINUTES = 600;
export const WATER_GOAL = 8;

const pad = (n) => String(n).padStart(2, "0");

/* ---------- dates ---------- */

/** Local calendar date as YYYY-MM-DD. */
export function dateKey(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseKey(key) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Add whole days to a YYYY-MM-DD key, handling month and year boundaries. */
export function addDays(key, n) {
  const d = parseKey(key);
  return dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

export function weekdayOf(key) {
  return parseKey(key).getDay();
}

const mean = (xs) => (xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length);
const round1 = (x) => (x === null ? null : Math.round(x * 10) / 10);

/* ---------- validation ---------- */

/**
 * Validate one check-in. Returns { ok: true, value } or { ok: false, errors }.
 * Errors map a field name to a message.
 */
export function validateEntry(input) {
  const errors = {};

  const moodRaw = input.mood === null || input.mood === undefined || input.mood === "" ? null : Number(input.mood);
  if (moodRaw !== null && !(Number.isInteger(moodRaw) && moodRaw >= 1 && moodRaw <= 5)) {
    errors.mood = "Choose a mood from 1 to 5.";
  }

  const sleepRaw = input.sleep === null || input.sleep === undefined || String(input.sleep).trim() === ""
    ? null
    : Number(input.sleep);
  const sleepOk = sleepRaw === null
    || (Number.isFinite(sleepRaw) && sleepRaw >= 0 && sleepRaw <= 24 && (sleepRaw * 2) % 1 === 0);
  if (!sleepOk) errors.sleep = "Sleep must be between 0 and 24 hours, in half-hour steps.";

  const water = Number(input.water ?? 0);
  if (!(Number.isInteger(water) && water >= 0 && water <= 30)) {
    errors.water = "Water must be a whole number of glasses from 0 to 30.";
  }

  const focus = Number(input.focus ?? 0);
  if (!(Number.isInteger(focus) && focus >= 0 && focus <= MAX_FOCUS_MINUTES)) {
    errors.focus = `Focus minutes must be a whole number from 0 to ${MAX_FOCUS_MINUTES}.`;
  }

  const habits = Array.isArray(input.habits) ? input.habits : [];
  const habitsOk = habits.length <= MAX_HABITS
    && habits.every((h) => typeof h === "string" && h.length > 0 && h.length <= 40);
  if (!habitsOk) errors.habits = "The habit list is not valid.";

  const note = String(input.note ?? "").trim();
  if (note.length > 1000) errors.note = "Keep notes under 1,000 characters.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: { mood: moodRaw, sleep: sleepRaw, water, focus, habits: [...new Set(habits)], note },
  };
}

/** Defensive read of a stored record. Returns null for anything malformed. */
export function normalizeEntry(raw) {
  if (!raw || typeof raw !== "object" || !/^\d{4}-\d{2}-\d{2}$/.test(raw.date)) return null;
  const result = validateEntry(raw);
  if (!result.ok) return null;
  return { date: raw.date, ...result.value, updated: Number(raw.updated) || 0 };
}

/* ---------- streaks and summaries ---------- */

/**
 * Streak of consecutive dates ending today. If today is not in the set yet,
 * the streak counts from yesterday, so it does not break at midnight.
 */
export function streakFrom(keys, today) {
  let cursor = keys.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (keys.has(cursor)) {
    n += 1;
    cursor = addDays(cursor, -1);
  }
  return n;
}

/** Longest run of consecutive dates anywhere in the set. */
export function longestRun(keys) {
  const sorted = [...keys].sort();
  let best = 0;
  let run = 0;
  let prev = null;
  for (const key of sorted) {
    run = prev !== null && addDays(prev, 1) === key ? run + 1 : 1;
    best = Math.max(best, run);
    prev = key;
  }
  return best;
}

export function summarize(entries, today) {
  const keys = new Set(entries.map((e) => e.date));
  const weekStart = addDays(today, -6);
  return {
    currentStreak: streakFrom(keys, today),
    longestStreak: longestRun(keys),
    thisWeek: entries.filter((e) => e.date >= weekStart && e.date <= today).length,
    total: entries.length,
    totalFocus: entries.reduce((sum, e) => sum + e.focus, 0),
    waterDays: entries.filter((e) => e.water >= WATER_GOAL).length,
    avgMood: round1(mean(entries.filter((e) => e.mood !== null).map((e) => e.mood))),
    avgSleep: round1(mean(entries.filter((e) => e.sleep !== null).map((e) => e.sleep))),
  };
}

/**
 * Fixed-length, day-by-day series ending on endKey. Days without an entry are null,
 * so charts show gaps instead of zeros.
 */
export function series(entries, endKey, days) {
  const byDate = new Map(entries.map((e) => [e.date, e]));
  const out = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = addDays(endKey, -i);
    const e = byDate.get(date);
    out.push({ date, mood: e ? e.mood : null, sleep: e ? e.sleep : null, water: e ? e.water : null });
  }
  return out;
}

/**
 * Calendar heatmap: columns are weeks (Sunday to Saturday), oldest first.
 * The last column is the week containing endKey. Days after endKey are marked future.
 */
export function heatmap(entries, endKey, weeks = 12) {
  const byDate = new Map(entries.map((e) => [e.date, e]));
  const thisWeekStart = addDays(endKey, -weekdayOf(endKey));
  const firstStart = addDays(thisWeekStart, -7 * (weeks - 1));
  const columns = [];
  for (let c = 0; c < weeks; c += 1) {
    const col = [];
    for (let r = 0; r < 7; r += 1) {
      const date = addDays(firstStart, c * 7 + r);
      const e = byDate.get(date);
      col.push({ date, mood: e ? e.mood : null, future: date > endKey });
    }
    columns.push(col);
  }
  return columns;
}

/* ---------- insights ---------- */

/**
 * Plain-language observations drawn from the user's own data.
 * Each rule needs a minimum sample before it says anything, so it never overclaims.
 */
export function insights(entries, habits) {
  const out = [];

  // Best weekday for mood.
  const byDay = Array.from({ length: 7 }, () => []);
  for (const e of entries) {
    if (e.mood !== null) byDay[weekdayOf(e.date)].push(e.mood);
  }
  const days = byDay
    .map((xs, i) => ({ i, n: xs.length, avg: mean(xs) }))
    .filter((d) => d.n >= 3);
  if (days.length >= 3) {
    const best = days.reduce((a, b) => (b.avg > a.avg ? b : a));
    out.push(`${WEEKDAYS[best.i]}s are your highest-mood day, averaging ${round1(best.avg)} of 5.`);
  }

  // Sleep and mood.
  const both = entries.filter((e) => e.mood !== null && e.sleep !== null);
  const rested = both.filter((e) => e.sleep >= 7).map((e) => e.mood);
  const shortSleep = both.filter((e) => e.sleep < 7).map((e) => e.mood);
  if (rested.length >= 3 && shortSleep.length >= 3) {
    const diff = mean(rested) - mean(shortSleep);
    if (diff >= 0.5) {
      out.push(`Your mood averages ${round1(diff)} points higher after 7 or more hours of sleep.`);
    }
  }

  // Habits and mood.
  for (const h of habits) {
    const done = [];
    const skipped = [];
    for (const e of entries) {
      if (e.mood === null) continue;
      (e.habits.includes(h.id) ? done : skipped).push(e.mood);
    }
    if (done.length >= 3 && skipped.length >= 3) {
      const diff = mean(done) - mean(skipped);
      if (diff >= 0.5) {
        out.push(`Your mood averages ${round1(diff)} points higher on days you did "${h.name}".`);
      }
    }
  }

  return out.slice(0, 4);
}

/* ---------- achievements ---------- */

export const BADGES = [
  { id: "first", name: "First step", hint: "Log your first check-in", hue: 150 },
  { id: "week", name: "Week of care", hint: "Log seven days in a row", hue: 205 },
  { id: "month", name: "Thirty days in", hint: "Log 30 check-ins", hue: 48 },
  { id: "hydrated", name: "Hydration hero", hint: "Reach 8 glasses on five days", hue: 190 },
  { id: "focus", name: "Deep work", hint: "Log 5 hours of focus time", hue: 22 },
  { id: "habit", name: "Habit builder", hint: "Keep one habit going for five days", hue: 300 },
];

/** The set of badge ids that the data has earned. */
export function earnedBadges(entries, habits) {
  const earned = new Set();
  if (entries.length >= 1) earned.add("first");
  if (longestRun(new Set(entries.map((e) => e.date))) >= 7) earned.add("week");
  if (entries.length >= 30) earned.add("month");
  if (entries.filter((e) => e.water >= WATER_GOAL).length >= 5) earned.add("hydrated");
  if (entries.reduce((sum, e) => sum + e.focus, 0) >= 300) earned.add("focus");
  for (const h of habits) {
    const dates = new Set(entries.filter((e) => e.habits.includes(h.id)).map((e) => e.date));
    if (longestRun(dates) >= 5) earned.add("habit");
  }
  return earned;
}

/* ---------- habits ---------- */

/** Habit ids are lowercase slugs with a short random suffix, so two habits can share a name. */
export function makeHabitId(name, rand = Math.random) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 20) || "habit";
  return `${slug}-${Math.floor(rand() * 1e6).toString(36)}`;
}

export function validHabitName(name) {
  const trimmed = String(name ?? "").trim();
  if (trimmed.length === 0) return { ok: false, message: "Give the habit a name." };
  if (trimmed.length > 30) return { ok: false, message: "Keep habit names under 30 characters." };
  return { ok: true, value: trimmed };
}

/* ======================================================================
   Elite features: settings, scoring, weekly views, journal search,
   import/export, sample data, routing and greetings.
   ====================================================================== */

export const PALETTES = ["sunset", "lagoon", "meadow"];
export const THEMES = ["system", "light", "dark"];
export const ROUTES = ["today", "habits", "journal", "trends", "focus", "breathe", "remind", "settings", "help"];
export const DEFAULT_SETTINGS = { focusGoal: 150, habitGoal: 15, palette: "sunset", theme: "system" };
export const DAILY_FOCUS_TARGET = 25;
export const MAX_IMPORT_ENTRIES = 5000;
export const SAMPLE_NOTE = "[sample]";

/** Settings are validated on the way in and on the way out, so bad values fall back to defaults. */
export function normalizeSettings(raw) {
  const s = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== "object") return s;
  const focus = Number(raw.focusGoal);
  if (Number.isInteger(focus) && focus >= 0 && focus <= 2000) s.focusGoal = focus;
  const habit = Number(raw.habitGoal);
  if (Number.isInteger(habit) && habit >= 0 && habit <= 500) s.habitGoal = habit;
  if (PALETTES.includes(raw.palette)) s.palette = raw.palette;
  if (THEMES.includes(raw.theme)) s.theme = raw.theme;
  return s;
}

/** Route names come from the URL hash. Anything unknown goes to Today. */
export function resolveRoute(hash) {
  const name = String(hash || "").replace(/^#\/?/, "");
  return ROUTES.includes(name) ? name : "today";
}

export function greeting(hour) {
  if (hour < 5) return "Still up";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  if (hour < 22) return "Good evening";
  return "Winding down";
}

/**
 * A 0 to 100 wellbeing score for one day.
 * Mood 30 points, sleep 25, water 15, habits 20, focus 10.
 * Each part is capped, so exceeding a target never pushes the score above 100.
 */
export function wellbeingScore(entry, habitCount) {
  if (!entry) return null;
  let score = 0;
  if (entry.mood !== null) score += (entry.mood / 5) * 30;
  if (entry.sleep !== null) score += Math.min(entry.sleep / 8, 1) * 25;
  score += Math.min(entry.water / WATER_GOAL, 1) * 15;
  if (habitCount > 0) score += Math.min(entry.habits.length / habitCount, 1) * 20;
  score += Math.min(entry.focus / DAILY_FOCUS_TARGET, 1) * 10;
  return Math.round(score);
}

/** Seven days ending on endKey, for each habit. Used by the weekly grid. */
export function habitWeek(entries, habits, endKey) {
  const byDate = new Map(entries.map((e) => [e.date, e]));
  const days = Array.from({ length: 7 }, (_, i) => addDays(endKey, i - 6));
  return habits.map((h) => ({
    id: h.id,
    name: h.name,
    days: days.map((date) => ({ date, done: Boolean(byDate.get(date)?.habits.includes(h.id)) })),
  }));
}

/** Percentage of the last `window` days on which the habit was done. */
export function habitRate(entries, habitId, endKey, window = 30) {
  const byDate = new Map(entries.map((e) => [e.date, e]));
  let done = 0;
  for (let i = 0; i < window; i += 1) {
    if (byDate.get(addDays(endKey, -i))?.habits.includes(habitId)) done += 1;
  }
  return Math.round((done / window) * 100);
}

const percent = (value, goal) => (goal === 0 ? 100 : Math.min(100, Math.round((value / goal) * 100)));

/** This week's progress against the user's goals. */
export function weeklyProgress(entries, habits, settings, endKey) {
  const start = addDays(endKey, -6);
  const week = entries.filter((e) => e.date >= start && e.date <= endKey);
  const habitIds = new Set(habits.map((h) => h.id));
  const focus = week.reduce((sum, e) => sum + e.focus, 0);
  const habitDone = week.reduce((sum, e) => sum + e.habits.filter((id) => habitIds.has(id)).length, 0);
  return {
    focus,
    focusGoal: settings.focusGoal,
    focusPct: percent(focus, settings.focusGoal),
    habitDone,
    habitGoal: settings.habitGoal,
    habitPct: percent(habitDone, settings.habitGoal),
  };
}

/** Journal search: notes only, optionally filtered by text and date range, newest first. */
export function filterNotes(entries, { query = "", from = null, to = null } = {}) {
  const q = query.trim().toLowerCase();
  return entries
    .filter((e) => e.note)
    .filter((e) => !from || e.date >= from)
    .filter((e) => !to || e.date <= to)
    .filter((e) => !q || e.note.toLowerCase().includes(q))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

export function buildExport(entries, habits, settings, now = new Date()) {
  return {
    format: "checkin-export",
    version: 2,
    exportedAt: now.toISOString(),
    settings: normalizeSettings(settings),
    habits,
    entries,
  };
}

/** Validate an imported file. Nothing is trusted until it has passed every check here. */
export function parseImport(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "That file isn't valid JSON." };
  }
  if (!data || data.format !== "checkin-export" || !Array.isArray(data.entries) || !Array.isArray(data.habits)) {
    return { ok: false, error: "That file isn't a Check-in export." };
  }
  if (data.entries.length > MAX_IMPORT_ENTRIES) {
    return { ok: false, error: `Imports are limited to ${MAX_IMPORT_ENTRIES} check-ins.` };
  }
  const habits = data.habits
    .filter((h) => h && typeof h.id === "string" && h.id.length > 0 && h.id.length <= 80)
    .map((h) => ({ id: h.id, check: validHabitName(h.name) }))
    .filter((h) => h.check.ok)
    .map((h) => ({ id: h.id, name: h.check.value }));
  const entries = data.entries.map((e) => normalizeEntry(e)).filter(Boolean);
  return {
    ok: true,
    entries,
    habits,
    settings: normalizeSettings(data.settings),
    skipped: data.entries.length - entries.length,
  };
}

/**
 * Deterministic sample data for demos and testing. The same inputs always give the same
 * output. Sample notes carry a marker, so clearing sample data never touches real entries.
 */
export function sampleEntries(endKey, habitIds, days = 21) {
  let seed = 7;
  const rand = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const notes = [
    "Good study session today",
    "Tired after the exam",
    "Went for a long walk",
    "Caught up with friends",
    "Felt a bit overwhelmed",
    "Quiet, steady day",
  ];
  const out = [];
  for (let i = 1; i <= days; i += 1) {
    if (rand() < 0.15) continue;
    out.push(normalizeEntry({
      date: addDays(endKey, -i),
      mood: 1 + Math.floor(rand() * 5),
      sleep: 5 + Math.floor(rand() * 7) * 0.5,
      water: Math.floor(rand() * 10),
      focus: Math.floor(rand() * 4) * 25,
      habits: habitIds.filter(() => rand() < 0.5),
      note: `${SAMPLE_NOTE} ${notes[Math.floor(rand() * notes.length)]}`,
      updated: 0,
    }));
  }
  return out.filter(Boolean);
}

export const isSampleEntry = (e) => typeof e.note === "string" && e.note.startsWith(SAMPLE_NOTE);
