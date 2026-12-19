import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeLesson, rememberLesson } from "../../src/journal/lessonRecord.js";

describe("grounded lessons", () => {
  it("rejects a generic restatement of the buy rules", () => {
    assert.equal(
      normalizeLesson("Always check DCF quality and positive cash flow before buying.", 4),
      null
    );
  });

  it("keeps a lesson that names a symbol and an event", () => {
    const lesson = normalizeLesson(
      "NVDA.US: post-earnings 3.2x ATR drop held support once OCF/NI stayed > 1.1.",
      4
    );
    assert.equal(lesson.addedCycle, 4);
    assert.equal(lesson.ttlCycles, 20);
    assert.match(lesson.text, /NVDA\.US/);
  });

  it("refreshes a near-copy instead of storing a second lesson", () => {
    const lessons = rememberLesson(
      [],
      "NVDA.US: post-earnings 3.2x ATR drop held support once OCF/NI stayed > 1.1.",
      4
    );
    rememberLesson(
      lessons,
      "NVDA.US: post-earnings 3.2x ATR drop held support once OCF/NI stayed above 1.1.",
      9
    );
    assert.equal(lessons.length, 1);
    assert.equal(lessons[0].addedCycle, 9);
    assert.equal(lessons[0].hits, 2);
    assert.match(lessons[0].text, /above 1\.1/);
  });
});
