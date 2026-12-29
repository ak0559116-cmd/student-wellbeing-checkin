import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  validateEntry, summarize, series, addDays, dateKey, normalizeEntry,
  heatmap, insights, earnedBadges, makeHabitId, validHabitName, longestRun, streakFrom,
} from "../js/logic.js";
import { isDue, currentHHMM } from "../js/reminders.js";
import { LocalStore } from "../js/storage.js";

const entry = (date, extra = {}) => ({
  date, mood: 3, sleep: 7, water: 4, focus: 0, habits: [], note: "", updated: 0, ...extra,
});

describe("validateEntry", () => {
  test("accepts a complete, valid check-in", () => {
    const r = validateEntry({ mood: "4", sleep: "7.5", water: 6, note: "  fine  ", focus: 25, habits: ["walk"] });
    assert.equal(r.ok, true);
    assert.deepEqual(r.value, { mood: 4, sleep: 7.5, water: 6, focus: 25, habits: ["walk"], note: "fine" });
  });

  test("treats empty optional fields as null and defaults focus and habits", () => {
    const r = validateEntry({ mood: null, sleep: "", water: 0, note: "" });
    assert.equal(r.ok, true);
    assert.equal(r.value.mood, null);
    assert.equal(r.value.sleep, null);
    assert.equal(r.value.focus, 0);
    assert.deepEqual(r.value.habits, []);
  });

  test("rejects a mood outside 1 to 5", () => {
    assert.ok(validateEntry({ mood: 6, sleep: null, water: 0, note: "" }).errors.mood);
  });

  test("rejects sleep that is out of range or not in half-hour steps", () => {
    assert.ok(validateEntry({ mood: 3, sleep: 25, water: 0, note: "" }).errors.sleep);
    assert.ok(validateEntry({ mood: 3, sleep: 7.25, water: 0, note: "" }).errors.sleep);
    assert.ok(validateEntry({ mood: 3, sleep: -1, water: 0, note: "" }).errors.sleep);
  });

  test("rejects a fractional or excessive water count", () => {
    assert.ok(validateEntry({ mood: 3, sleep: null, water: 2.5, note: "" }).errors.water);
    assert.ok(validateEntry({ mood: 3, sleep: null, water: 31, note: "" }).errors.water);
  });

  test("rejects focus minutes above the daily limit", () => {
    assert.ok(validateEntry({ mood: 3, water: 0, note: "", focus: 601 }).errors.focus);
    assert.ok(validateEntry({ mood: 3, water: 0, note: "", focus: -5 }).errors.focus);
  });

  test("rejects too many habits and duplicates are removed", () => {
    const many = Array.from({ length: 13 }, (_, i) => `h${i}`);
    assert.ok(validateEntry({ mood: 3, water: 0, note: "", habits: many }).errors.habits);
    const r = validateEntry({ mood: 3, water: 0, note: "", habits: ["a", "a", "b"] });
    assert.deepEqual(r.value.habits, ["a", "b"]);
  });

  test("rejects notes over 1000 characters", () => {
    assert.ok(validateEntry({ mood: 3, sleep: null, water: 0, note: "x".repeat(1001) }).errors.note);
  });
});

describe("normalizeEntry", () => {
  test("drops records with a malformed date or non-object shape", () => {
    assert.equal(normalizeEntry({ date: "19/12/2026", mood: 3 }), null);
    assert.equal(normalizeEntry(null), null);
    assert.equal(normalizeEntry({ value: 42 }), null);
  });

  test("keeps valid records and fills defaults for older data without habits or focus", () => {
    const e = normalizeEntry({ date: "2026-12-19", mood: 2, sleep: 6, water: 3 });
    assert.equal(e.date, "2026-12-19");
    assert.equal(e.mood, 2);
    assert.equal(e.focus, 0);
    assert.deepEqual(e.habits, []);
    assert.equal(e.note, "");
  });
});

describe("dates", () => {
  test("addDays crosses month and year boundaries", () => {
    assert.equal(addDays("2026-02-28", 1), "2026-03-01");
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  });

  test("dateKey formats local dates with zero padding", () => {
    assert.equal(dateKey(new Date(2026, 0, 5)), "2026-01-05");
  });
});

describe("streaks", () => {
  const today = "2026-12-19";

  test("current streak counts back from today", () => {
    const s = summarize([entry("2026-12-19"), entry("2026-12-18"), entry("2026-12-17"), entry("2026-12-15")], today);
    assert.equal(s.currentStreak, 3);
    assert.equal(s.longestStreak, 3);
  });

  test("streak stays alive from yesterday when today is not logged yet", () => {
    assert.equal(summarize([entry("2026-12-18"), entry("2026-12-17")], today).currentStreak, 2);
  });

  test("streak is zero when neither today nor yesterday is logged", () => {
    assert.equal(summarize([entry("2026-12-15")], today).currentStreak, 0);
  });

  test("longest run is found across a gap", () => {
    const keys = new Set([
      "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14",
    ]);
    assert.equal(longestRun(keys), 5);
    assert.equal(streakFrom(keys, today), 0);
  });
});

describe("summarize", () => {
  const today = "2026-12-19";

  test("averages ignore days where a field was left blank", () => {
    const s = summarize([
      entry("2026-12-19", { mood: 4, sleep: 8 }),
      entry("2026-12-18", { mood: null, sleep: null }),
      entry("2026-12-17", { mood: 2, sleep: 6 }),
    ], today);
    assert.equal(s.avgMood, 3);
    assert.equal(s.avgSleep, 7);
  });

  test("totals focus time and counts days that reached the water goal", () => {
    const s = summarize([
      entry("2026-12-19", { focus: 50, water: 8 }),
      entry("2026-12-18", { focus: 25, water: 3 }),
    ], today);
    assert.equal(s.totalFocus, 75);
    assert.equal(s.waterDays, 1);
  });

  test("returns null averages with no data", () => {
    const s = summarize([], today);
    assert.equal(s.avgMood, null);
    assert.equal(s.avgSleep, null);
    assert.equal(s.total, 0);
  });
});

describe("series", () => {
  test("returns one point per day ending on the given date, with nulls for gaps", () => {
    const pts = series([entry("2026-12-18", { mood: 4 })], "2026-12-19", 3);
    assert.deepEqual(pts.map((p) => p.date), ["2026-12-17", "2026-12-18", "2026-12-19"]);
    assert.equal(pts[0].mood, null);
    assert.equal(pts[1].mood, 4);
    assert.equal(pts[2].mood, null);
  });
});

describe("heatmap", () => {
  test("returns the requested number of week columns of seven days, ending on the given week", () => {
    const cols = heatmap([], "2026-12-19", 12);
    assert.equal(cols.length, 12);
    assert.ok(cols.every((c) => c.length === 7));
    const last = cols[11].map((c) => c.date);
    assert.equal(last[0], "2026-12-13");
    assert.equal(last[6], "2026-12-19");
  });

  test("marks days after today as future and places moods on their dates", () => {
    // 2026-12-16 is a Wednesday, so Thursday to Saturday of that week are in the future.
    const cols = heatmap([entry("2026-12-14", { mood: 5 })], "2026-12-16", 12);
    const cells = cols.flat();
    assert.equal(cells.find((c) => c.date === "2026-12-14").mood, 5);
    assert.equal(cells.find((c) => c.date === "2026-12-17").future, true);
    assert.equal(cells.find((c) => c.date === "2026-12-16").future, false);
  });
});

describe("insights", () => {
  test("says nothing when the sample is too small", () => {
    assert.deepEqual(insights([entry("2026-12-19")], []), []);
  });

  test("finds a habit that goes with a better mood, and names it", () => {
    const habits = [{ id: "walk", name: "Walk" }];
    const data = [
      entry("2026-12-01", { mood: 5, habits: ["walk"] }),
      entry("2026-12-02", { mood: 4, habits: ["walk"] }),
      entry("2026-12-03", { mood: 5, habits: ["walk"] }),
      entry("2026-12-04", { mood: 2, habits: [] }),
      entry("2026-12-05", { mood: 3, habits: [] }),
      entry("2026-12-06", { mood: 2, habits: [] }),
    ];
    const notes = insights(data, habits);
    assert.ok(notes.some((n) => n.includes('"Walk"')), notes.join(" | "));
  });

  test("finds the sleep effect only when both groups have enough days", () => {
    const data = [
      entry("2026-12-01", { mood: 5, sleep: 8 }),
      entry("2026-12-02", { mood: 4, sleep: 8 }),
      entry("2026-12-03", { mood: 5, sleep: 9 }),
      entry("2026-12-04", { mood: 2, sleep: 5 }),
      entry("2026-12-05", { mood: 2, sleep: 6 }),
      entry("2026-12-06", { mood: 3, sleep: 5 }),
    ];
    assert.ok(insights(data, []).some((n) => n.includes("7 or more hours")));
  });
});

describe("badges", () => {
  test("first step is earned by a single check-in", () => {
    assert.ok(earnedBadges([entry("2026-12-19")], []).has("first"));
  });

  test("week of care needs seven consecutive days", () => {
    const six = Array.from({ length: 6 }, (_, i) => entry(addDays("2026-12-01", i)));
    assert.equal(earnedBadges(six, []).has("week"), false);
    const seven = [...six, entry("2026-12-07")];
    assert.equal(earnedBadges(seven, []).has("week"), true);
  });

  test("deep work counts focus minutes across entries", () => {
    const data = [entry("2026-12-01", { focus: 200 }), entry("2026-12-02", { focus: 100 })];
    assert.ok(earnedBadges(data, []).has("focus"));
  });

  test("habit builder needs a single habit kept for five days", () => {
    const habits = [{ id: "read", name: "Read" }];
    const data = Array.from({ length: 5 }, (_, i) => entry(addDays("2026-12-01", i), { habits: ["read"] }));
    assert.ok(earnedBadges(data, habits).has("habit"));
  });
});

describe("habit helpers", () => {
  test("makeHabitId produces a readable slug with a suffix", () => {
    const id = makeHabitId("Call someone!", () => 0.5);
    assert.match(id, /^call-someone-[a-z0-9]+$/);
  });

  test("two habits with the same name get different ids", () => {
    assert.notEqual(makeHabitId("Walk", () => 0.1), makeHabitId("Walk", () => 0.9));
  });

  test("validHabitName trims, and rejects empty or long names", () => {
    assert.deepEqual(validHabitName("  Stretch  "), { ok: true, value: "Stretch" });
    assert.equal(validHabitName("   ").ok, false);
    assert.equal(validHabitName("x".repeat(31)).ok, false);
  });
});

describe("LocalStore", () => {
  function fakeStorage() {
    const data = new Map();
    return {
      getItem: (k) => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => data.set(k, String(v)),
      removeItem: (k) => data.delete(k),
    };
  }

  test("put replaces an entry for the same date and getAll returns the rest", async () => {
    const store = new LocalStore(fakeStorage());
    await store.put(normalizeEntry({ date: "2026-12-18", mood: 2 }));
    await store.put(normalizeEntry({ date: "2026-12-19", mood: 3 }));
    await store.put(normalizeEntry({ date: "2026-12-19", mood: 5 }));
    const all = await store.getAll();
    assert.equal(all.length, 2);
    assert.equal(all.find((e) => e.date === "2026-12-19").mood, 5);
  });

  test("meta values round-trip, and unknown names return null", async () => {
    const store = new LocalStore(fakeStorage());
    await store.setMeta("habits", [{ id: "walk", name: "Walk" }]);
    assert.deepEqual(await store.getMeta("habits"), [{ id: "walk", name: "Walk" }]);
    assert.equal(await store.getMeta("nothing"), null);
  });

  test("corrupt stored data is ignored rather than crashing", async () => {
    const storage = fakeStorage();
    storage.setItem("checkin.entries.v1", "{not json");
    const store = new LocalStore(storage);
    assert.deepEqual(await store.getAll(), []);
  });
});

describe("reminders", () => {
  test("is due at the chosen minute when it has not fired today", () => {
    const now = new Date(2026, 11, 19, 21, 0);
    assert.equal(currentHHMM(now), "21:00");
    assert.equal(isDue(now, { time: "21:00", lastFired: null }), true);
  });

  test("is not due a second time on the same day", () => {
    const now = new Date(2026, 11, 19, 21, 0);
    assert.equal(isDue(now, { time: "21:00", lastFired: "2026-12-19" }), false);
  });

  test("is not due at a different minute, or with no reminder set", () => {
    const now = new Date(2026, 11, 19, 21, 1);
    assert.equal(isDue(now, { time: "21:00", lastFired: null }), false);
    assert.equal(isDue(now, null), false);
  });
});

import {
  wellbeingScore, habitWeek, habitRate, weeklyProgress, filterNotes,
  buildExport, parseImport, sampleEntries, isSampleEntry, resolveRoute,
  greeting, normalizeSettings, DEFAULT_SETTINGS,
} from "../js/logic.js";

describe("wellbeing score", () => {
  test("is null without an entry", () => {
    assert.equal(wellbeingScore(null, 3), null);
  });

  test("a full, excellent day scores 100", () => {
    const full = entry("2026-12-19", { mood: 5, sleep: 8, water: 8, focus: 25, habits: ["a", "b"] });
    assert.equal(wellbeingScore(full, 2), 100);
  });

  test("a blank day scores 0 and never goes above 100 when targets are exceeded", () => {
    assert.equal(wellbeingScore(entry("2026-12-19", { mood: null, sleep: null, water: 0, focus: 0, habits: [] }), 3), 0);
    const over = entry("2026-12-19", { mood: 5, sleep: 12, water: 30, focus: 600, habits: ["a", "b", "c"] });
    assert.ok(wellbeingScore(over, 2) <= 100);
  });
});

describe("weekly habit grid and rates", () => {
  const habits = [{ id: "walk", name: "Walk" }];
  test("habitWeek returns seven days ending on endKey, with done flags", () => {
    const rows = habitWeek([entry("2026-12-19", { habits: ["walk"] })], habits, "2026-12-19");
    assert.equal(rows[0].days.length, 7);
    assert.equal(rows[0].days[6].date, "2026-12-19");
    assert.equal(rows[0].days[6].done, true);
    assert.equal(rows[0].days[5].done, false);
  });

  test("habitRate is the share of the window that was done", () => {
    const data = [entry("2026-12-19", { habits: ["walk"] }), entry("2026-12-18", { habits: ["walk"] })];
    assert.equal(habitRate(data, "walk", "2026-12-19", 4), 50);
    assert.equal(habitRate([], "walk", "2026-12-19", 30), 0);
  });
});

describe("weekly progress", () => {
  test("sums focus and habit completions for the last seven days only", () => {
    const settings = { ...DEFAULT_SETTINGS, focusGoal: 100, habitGoal: 4 };
    const habits = [{ id: "walk", name: "Walk" }];
    const data = [
      entry("2026-12-19", { focus: 50, habits: ["walk"] }),
      entry("2026-12-13", { focus: 25, habits: ["walk"] }),
      entry("2026-12-01", { focus: 999, habits: ["walk"] }),
    ];
    const p = weeklyProgress(data, habits, settings, "2026-12-19");
    assert.equal(p.focus, 75);
    assert.equal(p.habitDone, 2);
    assert.equal(p.focusPct, 75);
    assert.equal(p.habitPct, 50);
  });

  test("a zero goal counts as complete", () => {
    const p = weeklyProgress([], [], { ...DEFAULT_SETTINGS, focusGoal: 0 }, "2026-12-19");
    assert.equal(p.focusPct, 100);
  });
});

describe("journal search", () => {
  const data = [
    entry("2026-12-01", { note: "Exam was hard" }),
    entry("2026-12-05", { note: "" }),
    entry("2026-12-10", { note: "Long walk by the river" }),
  ];
  test("returns only entries with notes, newest first", () => {
    const r = filterNotes(data, {});
    assert.deepEqual(r.map((e) => e.date), ["2026-12-10", "2026-12-01"]);
  });

  test("searches case-insensitively", () => {
    assert.equal(filterNotes(data, { query: "RIVER" }).length, 1);
  });

  test("applies the date range", () => {
    assert.equal(filterNotes(data, { from: "2026-12-02" }).length, 1);
    assert.equal(filterNotes(data, { to: "2026-12-05" }).length, 1);
  });
});

describe("import and export", () => {
  test("an export can be read back by the importer", () => {
    const habits = [{ id: "walk", name: "Walk" }];
    const data = [entry("2026-12-19", { habits: ["walk"], note: "hi" })];
    const json = JSON.stringify(buildExport(data, habits, DEFAULT_SETTINGS));
    const r = parseImport(json);
    assert.equal(r.ok, true);
    assert.equal(r.entries.length, 1);
    assert.deepEqual(r.habits, habits);
    assert.equal(r.skipped, 0);
  });

  test("rejects invalid JSON and files that are not exports", () => {
    assert.equal(parseImport("{not json").ok, false);
    assert.equal(parseImport(JSON.stringify({ hello: 1 })).ok, false);
  });

  test("skips invalid entries instead of importing them", () => {
    const text = JSON.stringify({
      format: "checkin-export",
      entries: [{ date: "2026-12-19", mood: 3 }, { date: "bad", mood: 9 }],
      habits: [],
    });
    const r = parseImport(text);
    assert.equal(r.entries.length, 1);
    assert.equal(r.skipped, 1);
  });

  test("drops habits with empty or overlong names", () => {
    const text = JSON.stringify({
      format: "checkin-export",
      entries: [],
      habits: [{ id: "a", name: "" }, { id: "b", name: "x".repeat(40) }, { id: "c", name: "Stretch" }],
    });
    assert.deepEqual(parseImport(text).habits, [{ id: "c", name: "Stretch" }]);
  });
});

describe("sample data", () => {
  test("is deterministic and produces valid, marked entries", () => {
    const a = sampleEntries("2026-12-19", ["walk"], 21);
    const b = sampleEntries("2026-12-19", ["walk"], 21);
    assert.deepEqual(a, b);
    assert.ok(a.length > 10 && a.length <= 21);
    assert.ok(a.every(isSampleEntry));
    assert.ok(a.every((e) => e.date < "2026-12-19"));
  });

  test("real entries are not marked as sample", () => {
    assert.equal(isSampleEntry(entry("2026-12-19", { note: "my own note" })), false);
  });
});

describe("routing, greetings and settings", () => {
  test("resolveRoute accepts known routes and falls back to today", () => {
    assert.equal(resolveRoute("#habits"), "habits");
    assert.equal(resolveRoute("#/trends"), "trends");
    assert.equal(resolveRoute("#nonsense"), "today");
    assert.equal(resolveRoute(""), "today");
  });

  test("greeting follows the time of day", () => {
    assert.equal(greeting(8), "Good morning");
    assert.equal(greeting(14), "Good afternoon");
    assert.equal(greeting(20), "Good evening");
  });

  test("normalizeSettings rejects bad values and keeps good ones", () => {
    const s = normalizeSettings({ focusGoal: -5, habitGoal: 7, palette: "neon", theme: "dark" });
    assert.equal(s.focusGoal, DEFAULT_SETTINGS.focusGoal);
    assert.equal(s.habitGoal, 7);
    assert.equal(s.palette, DEFAULT_SETTINGS.palette);
    assert.equal(s.theme, "dark");
  });
});
