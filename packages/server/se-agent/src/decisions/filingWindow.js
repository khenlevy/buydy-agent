import { checkResult, ENTRY_DEFAULTS, ENTRY_EVENT_CLASSIFICATIONS } from "./entryDefaults.js";

const EVENT_SET = new Set(ENTRY_EVENT_CLASSIFICATIONS);

function daysAgo(publishedAt, now) {
  if (!publishedAt) return null;
  const at = publishedAt instanceof Date ? publishedAt : new Date(publishedAt);
  if (Number.isNaN(at.getTime())) return null;
  return (now.getTime() - at.getTime()) / (24 * 60 * 60 * 1000);
}

/**
 * @param {{
 *   items?: object[],
 *   loadError?: string|null,
 *   now?: Date,
 *   filingEventDays?: number,
 *   filingUnreachableDays?: number,
 * }} input
 */
export function evaluateFilingWindow(input = {}) {
  const now = input.now instanceof Date ? input.now : new Date();
  const eventDays = Number(input.filingEventDays) || ENTRY_DEFAULTS.filingEventDays;
  const unreachableDays =
    Number(input.filingUnreachableDays) || ENTRY_DEFAULTS.filingUnreachableDays;
  const reasons = [];

  if (input.loadError) {
    return checkResult(["filing_unreachable"], { loadError: input.loadError });
  }

  const items = Array.isArray(input.items) ? input.items : [];
  const events = [];
  let newestUnreachable = null;

  for (const item of items) {
    const age = daysAgo(item.publishedAt, now);
    if (age == null || age < 0) continue;
    const classification = String(item.classification || "")
      .trim()
      .toLowerCase();
    if (age <= eventDays && EVENT_SET.has(classification)) {
      events.push({
        id: item.id,
        classification,
        publishedAt: item.publishedAt,
        ageDays: age,
      });
    }
    if (item.access === "unreachable" && age <= unreachableDays) {
      if (!newestUnreachable || age < newestUnreachable.ageDays) {
        newestUnreachable = {
          id: item.id,
          reasonCode: item.reasonCode || null,
          publishedAt: item.publishedAt,
          ageDays: age,
        };
      }
    }
  }

  if (events.length > 0) reasons.push("filing_event_window");
  if (newestUnreachable) reasons.push("filing_unreachable");

  return checkResult(reasons, { events, newestUnreachable });
}
