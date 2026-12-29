// Storage adapters share one interface:
//   getAll(), put(entry)         daily check-ins
//   getMeta(name), setMeta(name, value)   small settings such as the habit list
// The rest of the app never touches localStorage directly.

import { normalizeEntry } from "./logic.js";

const LOCAL_ENTRIES_KEY = "checkin.entries.v1";
const LOCAL_META_KEY = "checkin.meta.v1";

/** localStorage can throw in sandboxed frames or when disabled. Return null instead. */
export function safeStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function readJSON(storage, key, fallback) {
  try {
    const raw = storage ? storage.getItem(key) : null;
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(storage, key, value) {
  try {
    if (storage) storage.setItem(key, JSON.stringify(value));
  } catch {
    /* quota or privacy mode: keep working from memory for this visit */
  }
}

/** Entries kept in this browser. Falls back to memory if storage is unavailable. */
export class LocalStore {
  constructor(storage = safeStorage()) {
    this.storage = storage;
    this.entries = null;
    this.meta = null;
  }

  loadEntries() {
    if (!this.entries) {
      const parsed = readJSON(this.storage, LOCAL_ENTRIES_KEY, []);
      this.entries = Array.isArray(parsed) ? parsed.map(normalizeEntry).filter(Boolean) : [];
    }
    return this.entries;
  }

  loadMeta() {
    if (!this.meta) this.meta = readJSON(this.storage, LOCAL_META_KEY, {});
    return this.meta;
  }

  async getAll() {
    return this.loadEntries().slice();
  }

  async put(entry) {
    const others = this.loadEntries().filter((e) => e.date !== entry.date);
    this.entries = [...others, entry];
    writeJSON(this.storage, LOCAL_ENTRIES_KEY, this.entries);
    return entry;
  }

  async deleteEntry(date) {
    this.entries = this.loadEntries().filter((e) => e.date !== date);
    writeJSON(this.storage, LOCAL_ENTRIES_KEY, this.entries);
  }

  async getMeta(name) {
    const value = this.loadMeta()[name];
    return value === undefined ? null : value;
  }

  async setMeta(name, value) {
    this.meta = { ...this.loadMeta(), [name]: value };
    writeJSON(this.storage, LOCAL_META_KEY, this.meta);
  }
}

/**
 * Create the app's store. It is async so that a server-backed store could be
 * added later without changing the calling code.
 */
export async function createStore() {
  return new LocalStore();
}
