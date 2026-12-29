import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { FocusTimer, remainingSeconds } from "../js/timer.js";

function harness() {
  const clock = { now: 0 };
  const ticks = [];
  let done = 0;
  const timer = new FocusTimer({
    onTick: (r) => ticks.push(r),
    onDone: () => { done += 1; },
    clock: () => clock.now,
  });
  return { clock, timer, ticks, doneCount: () => done };
}

describe("remainingSeconds", () => {
  test("rounds up and never goes negative", () => {
    assert.equal(remainingSeconds(10_000, 4_000), 6);
    assert.equal(remainingSeconds(10_000, 9_500), 1);
    assert.equal(remainingSeconds(10_000, 12_000), 0);
  });
});

describe("FocusTimer", () => {
  test("counts down from absolute time, so throttled ticks still land on the right value", () => {
    const h = harness();
    h.timer.set(10);
    h.timer.start();
    h.clock.now = 7_000;
    h.timer.tick();
    assert.equal(h.timer.remaining, 3);
    h.timer.stop();
  });

  test("finishes exactly once when time runs out", () => {
    const h = harness();
    h.timer.set(10);
    h.timer.start();
    h.clock.now = 10_000;
    h.timer.tick();
    h.timer.tick();
    assert.equal(h.doneCount(), 1);
    assert.equal(h.timer.running, false);
  });

  test("pause keeps the remaining time, and resume continues from there", () => {
    const h = harness();
    h.timer.set(10);
    h.timer.start();
    h.clock.now = 3_000;
    h.timer.pause();
    assert.equal(h.timer.remaining, 7);
    assert.equal(h.timer.running, false);
    h.clock.now = 60_000;
    h.timer.start();
    h.clock.now = 62_000;
    h.timer.tick();
    assert.equal(h.timer.remaining, 5);
    h.timer.stop();
  });

  test("reset returns to the chosen total", () => {
    const h = harness();
    h.timer.set(25);
    h.timer.start();
    h.clock.now = 5_000;
    h.timer.tick();
    h.timer.reset();
    assert.equal(h.timer.remaining, 25);
    assert.equal(h.timer.running, false);
  });

  test("starting with nothing left does nothing", () => {
    const h = harness();
    h.timer.set(0);
    h.timer.start();
    assert.equal(h.timer.running, false);
  });
});
