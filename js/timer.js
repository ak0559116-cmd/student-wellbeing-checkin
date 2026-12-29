// A countdown that stays accurate when the tab is throttled.
// It stores an absolute end time and recomputes the remaining seconds on every tick,
// instead of counting ticks, so background throttling cannot make it run slow.

/** Whole seconds left until endAt, never negative. */
export function remainingSeconds(endAt, now) {
  return Math.max(0, Math.ceil((endAt - now) / 1000));
}

export class FocusTimer {
  constructor({ onTick, onDone, clock = () => Date.now() }) {
    this.onTick = onTick;
    this.onDone = onDone;
    this.clock = clock;
    this.total = 0;
    this.remaining = 0;
    this.endAt = null;
    this.handle = null;
  }

  get running() {
    return this.endAt !== null;
  }

  /** Set a new total and reset to it. Stops any run in progress. */
  set(seconds) {
    this.stop();
    this.total = seconds;
    this.remaining = seconds;
    this.onTick(this.remaining);
  }

  start() {
    if (this.running || this.remaining <= 0) return;
    this.endAt = this.clock() + this.remaining * 1000;
    this.handle = setInterval(() => this.tick(), 250);
    this.tick();
  }

  pause() {
    if (!this.running) return;
    this.remaining = remainingSeconds(this.endAt, this.clock());
    this.stop();
    this.onTick(this.remaining);
  }

  reset() {
    this.set(this.total);
  }

  tick() {
    if (!this.running) return;
    this.remaining = remainingSeconds(this.endAt, this.clock());
    this.onTick(this.remaining);
    if (this.remaining <= 0) {
      this.stop();
      this.onDone();
    }
  }

  stop() {
    clearInterval(this.handle);
    this.handle = null;
    this.endAt = null;
  }
}
