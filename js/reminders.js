// Reminder state is { time: "HH:MM", lastFired: "YYYY-MM-DD" | null }.
// isDue is pure, so the scheduling rule can be tested without timers or notifications.

import { dateKey } from "./logic.js";
import { safeStorage } from "./storage.js";

const KEY = "checkin.reminder.v1";

export function currentHHMM(now = new Date()) {
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

/** Due when the clock shows the chosen minute and it has not fired yet today. */
export function isDue(now, reminder) {
  return Boolean(reminder) && reminder.time === currentHHMM(now) && reminder.lastFired !== dateKey(now);
}

export function loadReminder(storage = safeStorage()) {
  try {
    const value = JSON.parse(storage ? storage.getItem(KEY) : "null");
    return value && /^\d{2}:\d{2}$/.test(value.time) ? value : null;
  } catch {
    return null;
  }
}

export function saveReminder(reminder, storage = safeStorage()) {
  try {
    if (storage) storage.setItem(KEY, JSON.stringify(reminder));
  } catch {
    /* storage unavailable: the reminder lasts for this page load only */
  }
}

export function clearReminder(storage = safeStorage()) {
  try {
    if (storage) storage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function markFired(reminder, now = new Date(), storage = safeStorage()) {
  saveReminder({ ...reminder, lastFired: dateKey(now) }, storage);
}
