import { clipJournalText } from "./agentTraderJournal.js";
import { scaleAtNight } from "../llm/nightCapacity.js";

export const DEFAULT_LESSON_TTL_CYCLES = 20;

const LESSONS_MAX = 9;
const SYMBOL = /\b[A-Z0-9]{1,6}\.[A-Z]{1,5}\b/;
const ANCHORS = [
  "semiconductors",
  "utilities",
  "banks",
  "energy",
  "buyback",
  "nyse",
  "lse",
  "tse",
  "asx",
  "atr",
  "earnings",
  "guidance",
  "dividend",
  "stop",
  "spread",
  "volume",
];

/**
 * A lesson must name a symbol, a listed market, or a concrete event.
 * Bare words such as DCF are not symbols.
 *
 * @param {string} text
 */
export function lessonHasAnchor(text) {
  const value = String(text || "");
  if (SYMBOL.test(value) || value.includes("%")) return true;
  const lower = value.toLowerCase();
  return ANCHORS.some((word) => new RegExp(`\\b${word}\\b`, "i").test(lower));
}

function lessonTokens(text) {
  return new Set(
    String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .split(/\s+/)
      .filter((token) => token.length >= 3)
  );
}

function jaccard(left, right) {
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  const union = left.size + right.size - shared;
  return union === 0 ? 0 : shared / union;
}

function leadingSymbol(text) {
  const match = String(text || "").match(SYMBOL);
  return match ? match[0] : null;
}

/**
 * Normalize a lesson string or object. Plain strings inherit the current cycle.
 * Text with no concrete anchor is dropped.
 *
 * @param {string|object} entry
 * @param {number} [cycleCount]
 */
export function normalizeLesson(entry, cycleCount = 0) {
  const cycle = Number(cycleCount) || 0;
  const raw = typeof entry === "string" ? entry : entry?.text;
  const text = clipJournalText(raw, scaleAtNight(176));
  if (!text || !lessonHasAnchor(text)) return null;
  const addedCycle =
    entry && typeof entry === "object" && Number.isFinite(Number(entry.addedCycle))
      ? Number(entry.addedCycle)
      : cycle;
  const ttlCycles =
    entry && typeof entry === "object" && Number.isFinite(Number(entry.ttlCycles))
      ? Math.max(1, Number(entry.ttlCycles))
      : DEFAULT_LESSON_TTL_CYCLES;
  const hits =
    entry && typeof entry === "object" && Number.isFinite(Number(entry.hits))
      ? Math.max(1, Number(entry.hits))
      : 1;
  return { text, addedCycle, ttlCycles, hits };
}

/**
 * Insert a lesson, or refresh a near-duplicate and move it to the front.
 *
 * @param {Array<string|object>} lessons
 * @param {string|object} text
 * @param {number} [cycleCount]
 */
export function rememberLesson(lessons, text, cycleCount = 0) {
  const list = Array.isArray(lessons) ? lessons : [];
  const lesson = normalizeLesson(text, cycleCount);
  if (!lesson) return list;
  const nextTokens = lessonTokens(lesson.text);
  const nextSymbol = leadingSymbol(lesson.text);
  const index = list.findIndex((row) => {
    const prior = normalizeLesson(row, cycleCount);
    if (!prior) return false;
    const score = jaccard(nextTokens, lessonTokens(prior.text));
    const sameSymbol = nextSymbol && nextSymbol === leadingSymbol(prior.text);
    return score >= 0.6 || (sameSymbol && score >= 0.45);
  });
  if (index >= 0) {
    const prior = normalizeLesson(list[index], cycleCount);
    list.splice(index, 1);
    list.unshift({
      ...prior,
      text: lesson.text,
      addedCycle: lesson.addedCycle,
      hits: (Number(prior?.hits) || 1) + 1,
    });
    return list;
  }
  list.unshift(lesson);
  return list;
}

/**
 * Drop lessons past their TTL. Keep newest first, capped.
 *
 * @param {Array<string|object>} lessons
 * @param {number} [cycleCount]
 */
export function pruneLessons(lessons = [], cycleCount = 0) {
  const cycle = Number(cycleCount) || 0;
  return (Array.isArray(lessons) ? lessons : [])
    .map((row) => normalizeLesson(row, cycle))
    .filter(Boolean)
    .filter((row) => cycle - row.addedCycle <= row.ttlCycles)
    .slice(0, scaleAtNight(LESSONS_MAX));
}
