import { MOODS, MOOD_HUES, WEEKDAYS, BADGES, MAX_HABITS, MAX_FOCUS_MINUTES, DEFAULT_SETTINGS, ROUTES, PALETTES, THEMES, DAILY_FOCUS_TARGET, SAMPLE_NOTE, dateKey, addDays, weekdayOf, validateEntry, summarize, series, heatmap, insights, earnedBadges, makeHabitId, validHabitName, normalizeSettings, resolveRoute, greeting, wellbeingScore, habitWeek, habitRate, weeklyProgress, filterNotes, buildExport, parseImport, sampleEntries, isSampleEntry } from "./logic.js";
import { createStore, LocalStore } from "./storage.js";
import { renderLineChart } from "./chart.js";
import { loadReminder, saveReminder, clearReminder, isDue, currentHHMM, markFired } from "./reminders.js";
import { FocusTimer } from "./timer.js";
import { confetti } from "./effects.js";

/* ======================================================================
   Helpers and safety nets
   ====================================================================== */

const $ = (id) => document.getElementById(id);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const pad2 = (n) => String(n).padStart(2, "0");
const RING = 2 * Math.PI * 96;
const PHASES = [["Breathe in", 4], ["Hold", 4], ["Breathe out", 4], ["Hold", 4]];
const DEFAULT_HABITS = ["Walk", "Read", "Call someone"];
const FIELD_ERRORS = { mood: "err-mood", sleep: "err-sleep", note: "err-note" };
const VIEW_HEADINGS = {
  today: "hello", habits: "h-habits", journal: "h-journal", trends: "h-trends", focus: "h-focus",
  breathe: "h-breathe", remind: "h-remind", settings: "h-settings", help: "h-help",
};

/** Attach a listener if the element exists. A missing element is logged, not fatal. */
function on(id, eventName, handler) {
  const el = $(id);
  if (el) el.addEventListener(eventName, handler);
  else console.error(`Missing element #${id}; ${eventName} listener not attached.`);
}

/** No form in this app may reload the page. Form handlers still run before this. */
document.addEventListener("submit", (event) => event.preventDefault());

/** Unexpected errors are shown on the page rather than failing silently. */
window.addEventListener("error", (event) => {
  say("storage-status", "Something went wrong. Reload the page to try again.");
  console.error(event.error || event.message);
});

const state = {
  store: null,
  entries: [],
  habits: [],
  settings: { ...DEFAULT_SETTINGS },
  mood: 0,
  water: 0,
  ready: false,
};

const today = () => dateKey();
const entryFor = (date) => state.entries.find((e) => e.date === date) ?? null;
const blankEntry = (date) => ({ date, mood: null, sleep: null, water: 0, focus: 0, habits: [], note: "" });
const say = (id, text) => { const el = $(id); if (el) el.textContent = text; };

function notify(text) {
  const t = $("toast");
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => t.classList.remove("show"), 3200);
}

/** Every write goes through here, so badge celebrations happen in one place. */
async function persist(entry) {
  const before = earnedBadges(state.entries, state.habits);
  await state.store.put(entry);
  state.entries = state.entries.filter((e) => e.date !== entry.date).concat(entry);
  const after = earnedBadges(state.entries, state.habits);
  const fresh = BADGES.filter((b) => after.has(b.id) && !before.has(b.id));
  if (fresh.length > 0) {
    confetti();
    notify(`Badge unlocked: ${fresh.map((b) => b.name).join(", ")}`);
  }
}

async function readMeta(name) {
  try {
    return await state.store.getMeta(name);
  } catch {
    return null;
  }
}

/* ======================================================================
   Routing
   ====================================================================== */

function render() {
  const route = resolveRoute(location.hash);
  for (const r of ROUTES) $("view-" + r).hidden = r !== route;
  $$(".nav a").forEach((a) => {
    if (a.dataset.route === route) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  const link = $$(".nav a").find((a) => a.dataset.route === route);
  document.title = `${link ? link.textContent : "Check-in"} · Check-in`;

  if (route === "today") renderToday();
  if (route === "habits") renderHabits();
  if (route === "journal") renderJournal();
  if (route === "trends") renderTrends();
  if (route === "focus") renderFocusSide();
  if (route === "settings") renderSettings();

  const heading = $(VIEW_HEADINGS[route]);
  if (heading && state.ready) heading.focus({ preventScroll: true });
}

/* ======================================================================
   Appearance
   ====================================================================== */

function applySettings() {
  const { palette, theme } = state.settings;
  document.documentElement.dataset.palette = PALETTES.includes(palette) ? palette : "sunset";
  if (THEMES.includes(theme) && theme !== "system") document.documentElement.dataset.theme = theme;
  else document.documentElement.removeAttribute("data-theme");
  $$("[data-palette]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.palette === palette)));
}

function setMoodHue(mood) {
  document.documentElement.style.setProperty("--mood-h", String(mood ? MOOD_HUES[mood - 1] : 260));
}

/** A stable hue per habit, so each habit keeps its colour. */
function habitHue(id) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

async function saveSettings(next) {
  state.settings = normalizeSettings(next);
  applySettings();
  try {
    await state.store.setMeta("settings", state.settings);
    return true;
  } catch {
    notify("Couldn't save settings on this device.");
    return false;
  }
}

/* ======================================================================
   Today
   ====================================================================== */

function buildMoods() {
  const box = $("moods");
  box.replaceChildren();
  MOODS.forEach((label, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.dataset.value = String(i + 1);
    b.style.setProperty("--h", String(MOOD_HUES[i]));
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", "false");
    b.addEventListener("click", () => {
      state.mood = i + 1;
      paintMoods();
      setMoodHue(state.mood);
    });
    box.append(b);
  });
}

function paintMoods() {
  $$("#moods button").forEach((b) => {
    b.setAttribute("aria-checked", String(Number(b.dataset.value) === state.mood));
  });
}

function paintWater() {
  say("water-n", String(state.water));
}

function renderHabitChecks(checked) {
  const list = $("habit-list");
  list.replaceChildren();
  if (state.habits.length === 0) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "No habits yet. Add some on the Habits page.";
    list.append(p);
    return;
  }
  for (const h of state.habits) {
    const label = document.createElement("label");
    label.className = "habit";
    label.style.setProperty("--h", String(habitHue(h.id)));
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = h.id;
    input.checked = checked.has(h.id);
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.textContent = h.name;
    label.append(input, dot, text);
    list.append(label);
  }
}

function checkedHabitIds() {
  return $$("#habit-list input:checked").map((i) => i.value);
}

function fillForm(entry) {
  state.mood = entry && entry.mood ? entry.mood : 0;
  state.water = entry ? entry.water : 0;
  $("sleep").value = entry && entry.sleep !== null ? String(entry.sleep) : "";
  $("note").value = entry ? entry.note : "";
  paintMoods();
  paintWater();
  setMoodHue(state.mood);
  renderHabitChecks(new Set(entry ? entry.habits : []));
}

function clearFormErrors() {
  Object.values(FIELD_ERRORS).forEach((id) => say(id, ""));
  say("form-status", "");
}

function showFormErrors(errors) {
  for (const [field, message] of Object.entries(errors)) {
    if (FIELD_ERRORS[field]) say(FIELD_ERRORS[field], message);
    else say("form-status", message);
  }
}

function scoreLabel(score) {
  if (score >= 80) return "An excellent day. Keep it going.";
  if (score >= 55) return "A solid day.";
  if (score >= 30) return "A gentler day. That counts too.";
  return "A hard day. Be kind to yourself.";
}

function renderToday() {
  const now = new Date();
  say("hello", greeting(now.getHours()));
  say("today-date", now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }));

  const score = wellbeingScore(entryFor(today()), state.habits.length);
  $("score-ring-bar").style.strokeDashoffset = String(RING * (1 - (score ?? 0) / 100));
  say("score-value", score === null ? "–" : String(score));
  say("score-label", score === null ? "Log today to see your score." : scoreLabel(score));

  const s = summarize(state.entries, today());
  say("stat-streak", `${s.currentStreak} ${s.currentStreak === 1 ? "day" : "days"}`);
  const weekCount = state.entries.filter((e) => e.date >= addDays(today(), -6)).length;
  say("stat-week", `${weekCount} of 7`);
  const wp = weeklyProgress(state.entries, state.habits, state.settings, today());
  say("stat-focus", `${wp.focus} of ${state.settings.focusGoal} min`);
}

on("w-minus", "click", () => {
  state.water = Math.max(0, state.water - 1);
  paintWater();
});

on("w-plus", "click", () => {
  state.water = Math.min(30, state.water + 1);
  paintWater();
});

on("checkin", "submit", async () => {
  if (!state.ready) return;
  clearFormErrors();
  const existing = entryFor(today());
  const result = validateEntry({
    mood: state.mood || null,
    sleep: $("sleep").value,
    water: state.water,
    note: $("note").value,
    habits: checkedHabitIds(),
    focus: existing ? existing.focus : 0,
  });
  if (!result.ok) {
    showFormErrors(result.errors);
    return;
  }
  $("save").disabled = true;
  say("form-status", "Saving…");
  try {
    await persist({ date: today(), ...result.value, updated: Date.now() });
    say("form-status", "Saved for today.");
    renderToday();
  } catch (error) {
    console.error(error);
    say("form-status", "Couldn't save. Your entry is still here, so try again.");
  } finally {
    $("save").disabled = false;
  }
});

/* ======================================================================
   Habits
   ====================================================================== */

function renderHabits() {
  const days = Array.from({ length: 7 }, (_, i) => addDays(today(), i - 6));

  const head = $("grid-head");
  head.replaceChildren();
  const nameTh = document.createElement("th");
  nameTh.scope = "col";
  nameTh.textContent = "Habit";
  const rateTh = document.createElement("th");
  rateTh.scope = "col";
  rateTh.className = "num";
  rateTh.textContent = "30-day";
  head.append(nameTh, rateTh);
  for (const date of days) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = `${WEEKDAYS[weekdayOf(date)].slice(0, 3)} ${Number(date.slice(8))}`;
    head.append(th);
  }

  const body = $("habit-grid-body");
  body.replaceChildren();
  for (const row of habitWeek(state.entries, state.habits, today())) {
    const tr = document.createElement("tr");
    const th = document.createElement("th");
    th.scope = "row";
    const cell = document.createElement("div");
    cell.className = "habit-name-cell";
    cell.style.setProperty("--h", String(habitHue(row.id)));
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.setAttribute("aria-hidden", "true");
    const name = document.createElement("span");
    name.textContent = row.name;
    cell.append(dot, name);
    th.append(cell);

    const rate = document.createElement("td");
    rate.className = "rate";
    rate.textContent = `${habitRate(state.entries, row.id, today())}%`;
    tr.append(th, rate);

    for (const day of row.days) {
      const td = document.createElement("td");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "day-toggle";
      btn.style.setProperty("--h", String(habitHue(row.id)));
      btn.setAttribute("aria-pressed", String(day.done));
      const label = `${row.name}, ${WEEKDAYS[weekdayOf(day.date)]} ${day.date}: ${day.done ? "done" : "not done"}`;
      btn.setAttribute("aria-label", label);
      btn.title = label;
      btn.addEventListener("click", () => toggleHabit(row.id, day.date));
      td.append(btn);
      tr.append(td);
    }
    body.append(tr);
  }

  $("habit-grid-empty").hidden = state.habits.length > 0;
  say("habit-count", `${state.habits.length} of ${MAX_HABITS} habits`);
  renderHabitManager();
}

function renderHabitManager() {
  const list = $("habit-manage");
  list.replaceChildren();
  for (const h of state.habits) {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = h.name;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "link";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", `Remove habit ${h.name}`);
    remove.addEventListener("click", () => removeHabit(h.id));
    li.append(name, remove);
    list.append(li);
  }
}

async function saveHabits(list) {
  state.habits = list;
  try {
    await state.store.setMeta("habits", list);
    return true;
  } catch {
    notify("Couldn't save your habit list on this device.");
    return false;
  }
}

async function toggleHabit(habitId, date) {
  if (!state.ready) return;
  const base = entryFor(date) ?? blankEntry(date);
  const done = base.habits.includes(habitId);
  const habits = done ? base.habits.filter((x) => x !== habitId) : [...base.habits, habitId];
  try {
    await persist({ ...base, habits, updated: Date.now() });
    if (date === today()) {
      const box = $("habit-list").querySelector(`input[value="${habitId}"]`);
      if (box) box.checked = !done;
    }
    renderHabits();
    renderToday();
  } catch (error) {
    console.error(error);
    notify("Couldn't update that habit. Try again.");
  }
}

async function removeHabit(id) {
  const keep = new Set(checkedHabitIds());
  keep.delete(id);
  await saveHabits(state.habits.filter((h) => h.id !== id));
  renderHabitChecks(keep);
  renderHabits();
}

on("habit-add", "submit", async (event) => {
  event.preventDefault();
  if (!state.ready) {
    say("habit-status", "Still loading. Try again in a moment.");
    return;
  }
  const check = validHabitName($("habit-name").value);
  if (!check.ok) {
    say("habit-status", check.message);
    return;
  }
  if (state.habits.length >= MAX_HABITS) {
    say("habit-status", `You can track up to ${MAX_HABITS} habits.`);
    return;
  }
  const saved = await saveHabits([...state.habits, { id: makeHabitId(check.value), name: check.value }]);
  if (!saved) return;
  $("habit-name").value = "";
  say("habit-status", `Added "${check.value}".`);
  renderHabitChecks(new Set(checkedHabitIds()));
  renderHabits();
});

/* ======================================================================
   Journal
   ====================================================================== */

function renderJournal() {
  const items = filterNotes(state.entries, {
    query: $("journal-q").value,
    from: $("journal-from").value || null,
    to: $("journal-to").value || null,
  });
  const list = $("journal-list");
  list.replaceChildren();
  for (const e of items) {
    const li = document.createElement("li");
    li.style.setProperty("--h", String(e.mood ? MOOD_HUES[e.mood - 1] : 260));

    const meta = document.createElement("div");
    meta.className = "journal-meta";
    const when = document.createElement("strong");
    when.textContent = `${WEEKDAYS[weekdayOf(e.date)]}, ${e.date}`;
    const mood = document.createElement("span");
    mood.textContent = e.mood ? MOODS[e.mood - 1] : "No mood logged";
    meta.append(when, mood);
    if (e.sleep !== null) {
      const sleep = document.createElement("span");
      sleep.textContent = `${e.sleep} h sleep`;
      meta.append(sleep);
    }
    if (isSampleEntry(e)) {
      const tag = document.createElement("span");
      tag.textContent = "sample";
      meta.append(tag);
    }

    const note = document.createElement("p");
    note.className = "journal-note";
    note.textContent = e.note;
    li.append(meta, note);
    list.append(li);
  }
  say("journal-count", `${items.length} ${items.length === 1 ? "note" : "notes"}`);
  $("journal-empty").hidden = items.length > 0;
}

["journal-q", "journal-from", "journal-to"].forEach((id) => on(id, "input", renderJournal));

/* ======================================================================
   Trends
   ====================================================================== */

function setMeter(id, pct) {
  const bar = $(id);
  bar.style.width = `${pct}%`;
  bar.parentElement.setAttribute("aria-valuenow", String(pct));
}

function renderTrends() {
  const endKey = today();
  const s = summarize(state.entries, endKey);
  const wp = weeklyProgress(state.entries, state.habits, state.settings, endKey);

  const rows = [
    ["Current streak", `${s.currentStreak} ${s.currentStreak === 1 ? "day" : "days"}`],
    ["Longest streak", `${s.longestStreak} ${s.longestStreak === 1 ? "day" : "days"}`],
    ["Average mood", s.avgMood === null ? "No data yet" : `${s.avgMood} of 5`],
    ["Average sleep", s.avgSleep === null ? "No data yet" : `${s.avgSleep} hours`],
    ["Focus time, all", `${(s.totalFocus / 60).toFixed(1)} hours`],
    ["Days at water goal", `${s.waterDays}`],
  ];
  const dl = $("stats");
  dl.replaceChildren();
  for (const [term, value] of rows) {
    const div = document.createElement("div");
    const dt = document.createElement("dt");
    dt.textContent = term;
    const dd = document.createElement("dd");
    dd.textContent = value;
    div.append(dt, dd);
    dl.append(div);
  }

  setMeter("meter-focus", wp.focusPct);
  setMeter("meter-habit", wp.habitPct);

  const box = $("heatmap");
  box.replaceChildren();
  for (const week of heatmap(state.entries, endKey, 12)) {
    const column = document.createElement("div");
    column.className = "column";
    for (const cell of week) {
      const span = document.createElement("span");
      span.className = "cell";
      if (cell.future) {
        span.classList.add("future");
      } else {
        const label = cell.mood ? MOODS[cell.mood - 1] : "no check-in";
        if (cell.mood) span.style.background = `hsl(${MOOD_HUES[cell.mood - 1]} 85% 58%)`;
        span.title = `${cell.date}: ${label}`;
        span.setAttribute("role", "img");
        span.setAttribute("aria-label", `${cell.date}: ${label}`);
      }
      column.append(span);
    }
    box.append(column);
  }

  const points = series(state.entries, endKey, 30);
  renderLineChart($("chart-mood"), points.map((p) => p.mood), { min: 1, max: 5, label: "Mood, last 30 days" });
  renderLineChart($("chart-sleep"), points.map((p) => p.sleep), { min: 0, max: 12, label: "Sleep hours, last 30 days" });
  say("trend-empty", state.entries.length === 0 ? "No check-ins yet. Save today, or load sample data in Settings." : "");

  const earned = earnedBadges(state.entries, state.habits);
  const badges = $("badges");
  badges.replaceChildren();
  for (const b of BADGES) {
    const li = document.createElement("li");
    li.className = "badge" + (earned.has(b.id) ? "" : " locked");
    li.style.setProperty("--h", String(b.hue));
    const name = document.createElement("strong");
    name.textContent = b.name;
    const hint = document.createElement("span");
    hint.textContent = earned.has(b.id) ? "Earned" : b.hint;
    li.append(name, hint);
    badges.append(li);
  }

  const list = $("insights");
  list.replaceChildren();
  const notes = insights(state.entries, state.habits);
  for (const note of notes) {
    const li = document.createElement("li");
    li.textContent = note;
    list.append(li);
  }
  say("insights-empty", notes.length === 0 ? "Patterns appear after a few weeks of check-ins." : "");
}

/* ======================================================================
   Focus
   ====================================================================== */

function paintFocus(remaining) {
  const total = focusTimer.total || 1;
  $("ring-bar").style.strokeDashoffset = String(RING * (1 - remaining / total));
  say("focus-time", `${pad2(Math.floor(remaining / 60))}:${pad2(remaining % 60)}`);
  let label = "Start";
  if (focusTimer.running) label = "Pause";
  else if (remaining > 0 && remaining < total) label = "Resume";
  say("focus-toggle", label);
}

function renderFocusSide() {
  const wp = weeklyProgress(state.entries, state.habits, state.settings, today());
  say("focus-week", `${wp.focus} of ${state.settings.focusGoal} focus minutes this week`);
}

async function logFocus(minutes) {
  const base = entryFor(today()) ?? blankEntry(today());
  const focus = Math.min(MAX_FOCUS_MINUTES, base.focus + minutes);
  try {
    await persist({ ...base, focus, updated: Date.now() });
    say("focus-status", `Session complete. ${minutes} minutes added to today.`);
    renderFocusSide();
  } catch (error) {
    console.error(error);
    say("focus-status", "The session finished, but it couldn't be saved. Try again later.");
  }
}

const focusTimer = new FocusTimer({
  onTick: paintFocus,
  onDone: () => {
    say("focus-status", "Time is up. Logging your session…");
    confetti();
    logFocus(Math.round(focusTimer.total / 60));
    focusTimer.reset();
    paintFocus(focusTimer.remaining);
  },
});

$$("[data-minutes]").forEach((b) => {
  b.addEventListener("click", () => {
    const minutes = Number(b.dataset.minutes);
    focusTimer.set(minutes * 60);
    $$("[data-minutes]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    say("focus-status", `Ready. A ${minutes}-minute session.`);
  });
});

on("focus-toggle", "click", () => {
  if (focusTimer.running) {
    focusTimer.pause();
    say("focus-status", "Paused.");
    return;
  }
  if (focusTimer.remaining <= 0) focusTimer.reset();
  focusTimer.start();
  say("focus-status", "Focusing. Stay with it.");
});

on("focus-reset", "click", () => {
  focusTimer.reset();
  say("focus-status", "Reset.");
});

/* ======================================================================
   Breathing
   ====================================================================== */

let breathTimer = null;
let breathStep = 0;
let breathing = false;

function tickBreath() {
  const [label, seconds] = PHASES[breathStep];
  $("orb").classList.toggle("big", breathStep < 2);
  say("phase", `${label}, ${seconds} seconds`);
  breathStep = (breathStep + 1) % PHASES.length;
  breathTimer = setTimeout(tickBreath, seconds * 1000);
}

function stopBreath() {
  breathing = false;
  clearTimeout(breathTimer);
  $("orb").classList.remove("big");
  say("breathe-toggle", "Start");
  say("phase", "Paused. Start again whenever you like.");
}

on("breathe-toggle", "click", () => {
  if (breathing) {
    stopBreath();
    return;
  }
  breathing = true;
  breathStep = 0;
  say("breathe-toggle", "Stop");
  tickBreath();
});

/* ======================================================================
   Reminders
   ====================================================================== */

const notificationsSupported = () => "Notification" in window;
const notificationsAllowed = () => notificationsSupported() && Notification.permission === "granted";

function paintReminder() {
  const r = loadReminder();
  $("remind-time").value = r ? r.time : "21:00";
  say("remind-on", r ? "Update reminder" : "Turn on reminder");
  $("remind-off").disabled = !r;
  if (!r) {
    say("remind-status", "No reminder set.");
    return;
  }
  let text = `Reminder set for ${r.time}.`;
  if (!notificationsAllowed()) text += " Notifications are off, so you'll see a message on this page instead.";
  say("remind-status", text);
}

on("remind-on", "click", async () => {
  const time = $("remind-time").value;
  if (!time) {
    say("remind-status", "Pick a time first.");
    return;
  }
  if (notificationsSupported() && Notification.permission === "default") {
    try {
      await Notification.requestPermission();
    } catch {
      /* dismissed: the on-page message still works */
    }
  }
  saveReminder({ time, lastFired: null });
  paintReminder();
});

on("remind-off", "click", () => {
  clearReminder();
  paintReminder();
});

setInterval(() => {
  const r = loadReminder();
  if (!isDue(new Date(), r)) return;
  markFired(r);
  say("remind-status", `Time for your check-in (${currentHHMM()}). How has today felt?`);
  notify("Time for your check-in");
  if (notificationsAllowed()) {
    try {
      new Notification("Time for your check-in", { body: "How has today felt?" });
    } catch {
      /* some browsers block notifications in embedded frames */
    }
  }
}, 20000);

/* ======================================================================
   Settings
   ====================================================================== */

function renderSettings() {
  $("goal-focus").value = String(state.settings.focusGoal);
  $("goal-habit").value = String(state.settings.habitGoal);
  $("theme").value = state.settings.theme;
  applySettings();
}

on("settings-form", "submit", async () => {
  if (!state.ready) return;
  const errors = {};
  const focusGoal = Number($("goal-focus").value);
  const habitGoal = Number($("goal-habit").value);
  if (!Number.isInteger(focusGoal) || focusGoal < 0 || focusGoal > 2000) errors.focus = "Use a whole number from 0 to 2000.";
  if (!Number.isInteger(habitGoal) || habitGoal < 0 || habitGoal > 500) errors.habit = "Use a whole number from 0 to 500.";
  say("err-goal-focus", errors.focus ?? "");
  say("err-goal-habit", errors.habit ?? "");
  if (Object.keys(errors).length > 0) return;
  const ok = await saveSettings({ ...state.settings, focusGoal, habitGoal });
  if (ok) say("settings-status", "Goals saved.");
});

$$("[data-palette]").forEach((b) => {
  b.addEventListener("click", async () => {
    if (!state.ready) return;
    await saveSettings({ ...state.settings, palette: b.dataset.palette });
  });
});

on("theme", "change", async (event) => {
  if (!state.ready) return;
  await saveSettings({ ...state.settings, theme: event.target.value });
});

on("export", "click", () => {
  const payload = buildExport(state.entries, state.habits, state.settings);
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `checkin-${today()}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  say("import-status", "Your export is downloading.");
});

on("import-file", "change", async (event) => {
  const input = event.target;
  const file = input.files && input.files[0];
  input.value = "";
  if (!file || !state.ready) return;
  if (file.size > 2_000_000) {
    say("import-status", "That file is too large. Exports are normally well under 2 MB.");
    return;
  }
  const result = parseImport(await file.text());
  if (!result.ok) {
    say("import-status", result.error);
    return;
  }
  try {
    const known = new Set(state.habits.map((h) => h.id));
    await saveHabits([...state.habits, ...result.habits.filter((h) => !known.has(h.id))]);
    for (const entry of result.entries) await state.store.put(entry);
    state.entries = await state.store.getAll();
    await saveSettings(result.settings);
    const note = result.skipped ? `, skipped ${result.skipped} invalid` : "";
    say("import-status", `Imported ${result.entries.length} check-ins${note}. Days that already existed were replaced.`);
    renderToday();
    renderHabits();
  } catch (error) {
    console.error(error);
    say("import-status", "The import stopped partway. Check your data, then try again.");
  }
});

on("sample-load", "click", async () => {
  if (!state.ready) return;
  const samples = sampleEntries(today(), state.habits.map((h) => h.id), 21).filter((s) => !entryFor(s.date));
  if (samples.length === 0) {
    say("data-status", "Sample data is already loaded.");
    return;
  }
  try {
    for (const s of samples) await state.store.put(s);
    state.entries = await state.store.getAll();
    say("data-status", `Added ${samples.length} sample days. Open Trends to see them.`);
    renderToday();
  } catch (error) {
    console.error(error);
    say("data-status", "Couldn't add the sample data. Try again.");
  }
});

on("sample-clear", "click", async () => {
  if (!state.ready) return;
  const samples = state.entries.filter(isSampleEntry);
  if (samples.length === 0) {
    say("data-status", "There is no sample data to clear.");
    return;
  }
  try {
    for (const s of samples) await state.store.deleteEntry(s.date);
    state.entries = await state.store.getAll();
    say("data-status", `Removed ${samples.length} sample days. Your own check-ins are untouched.`);
    renderToday();
  } catch (error) {
    console.error(error);
    say("data-status", "Couldn't remove the sample data. Try again.");
  }
});

/* ======================================================================
   Start-up
   ====================================================================== */

async function loadHabits() {
  try {
    const saved = await state.store.getMeta("habits");
    if (Array.isArray(saved)) return saved;
  } catch {
    /* fall through to the defaults */
  }
  const defaults = DEFAULT_HABITS.map((name) => ({ id: makeHabitId(name), name }));
  state.habits = defaults;
  try {
    await state.store.setMeta("habits", defaults);
  } catch {
    /* kept in memory for this visit */
  }
  return defaults;
}

async function init() {
  buildMoods();
  say("storage-status", "Connecting…");

  state.store = await createStore();
  try {
    state.entries = await state.store.getAll();
  } catch (error) {
    console.error(error);
    state.store = new LocalStore();
    state.entries = await state.store.getAll();
  }
  state.habits = await loadHabits();
  state.settings = normalizeSettings(await readMeta("settings"));
  applySettings();

  say("storage-status", "Your check-ins are saved in this browser.");

  state.ready = true;
  $("save").disabled = false;
  fillForm(entryFor(today()));
  focusTimer.set(25 * 60);
  paintReminder();
  window.addEventListener("hashchange", render);
  render();
}

init().catch((error) => {
  console.error(error);
  say("storage-status", "Something went wrong loading your check-ins. Reload the page to try again.");
});
