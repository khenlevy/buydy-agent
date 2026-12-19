// Single prompt-shrinking edits, in priority order; each returns a new message list or null when it cannot shrink.
import { toolResultText, toolRoundIndexes } from "./toolBlocks.js";

const OMITTED_DIGEST = "digest omitted";
const SHORT_UNREADABLE = "UNREADABLE filing.";

/** The board comparison and working memory are never trimmed. */
function protectedSection(section) {
  return /BOARD DUEL|WORKING MEMORY/.test(section);
}

/** Drops the last non-empty line (after the heading) of a DOSSIER section. */
function trimDossierSection(section) {
  if (!/DOSSIER/i.test(section)) return null;
  const lines = section.split("\n");
  const drop = lines.findLastIndex((line, index) => index > 0 && line.trim());
  if (drop < 0) return null;
  lines.splice(drop, 1);
  return lines.join("\n");
}

/** Replaces each long UNREADABLE filing note with a short marker. */
function shortenUnreadable(section) {
  if (!section.includes("UNREADABLE") || protectedSection(section)) return null;
  const next = section
    .split("\n")
    .map((line) =>
      line.includes("UNREADABLE") && line.trim() !== SHORT_UNREADABLE ? SHORT_UNREADABLE : line
    )
    .join("\n");
  return next === section ? null : next;
}

/** Applies `edit` to the first unprotected "\n\n" section it changes; null when none changes. */
function rewriteUserText(text, edit) {
  const sections = String(text || "").split("\n\n");
  for (let index = 0; index < sections.length; index += 1) {
    if (protectedSection(sections[index])) continue;
    const next = edit(sections[index]);
    if (next != null && next !== sections[index]) {
      sections[index] = next;
      return sections.join("\n\n");
    }
  }
  return null;
}

function withBlock(messages, index, blockIndex, block) {
  const next = messages.slice();
  const content = messages[index].content.slice();
  content[blockIndex] = block;
  next[index] = { ...messages[index], content };
  return next;
}

/** Replaces the oldest tool result (outside the latest round) with "digest omitted". */
export function dropOldestToolDigest(messages) {
  const rounds = toolRoundIndexes(messages);
  const latest = rounds.length ? rounds[rounds.length - 1] : -1;
  for (let index = 0; index < messages.length; index += 1) {
    if (index === latest || !Array.isArray(messages[index]?.content)) continue;
    const blockIndex = messages[index].content.findIndex(
      (block) => block?.type === "tool_result" && toolResultText(block) !== OMITTED_DIGEST
    );
    if (blockIndex < 0) continue;
    const block = messages[index].content[blockIndex];
    return withBlock(messages, index, blockIndex, { ...block, content: OMITTED_DIGEST });
  }
  return null;
}

/** Applies a section edit to the first string-content message it changes. */
function trimUser(messages, edit) {
  for (let index = 0; index < messages.length; index += 1) {
    const msg = messages[index];
    if (typeof msg?.content !== "string") continue;
    const nextText = rewriteUserText(msg.content, edit);
    if (nextText == null) continue;
    const next = messages.slice();
    next[index] = { ...msg, content: nextText };
    return next;
  }
  return null;
}

export const trimDossier = (messages) => trimUser(messages, trimDossierSection);
export const trimUnreadable = (messages) => trimUser(messages, shortenUnreadable);

/** Trim order: older tool digests, then dossier lines, then long unreadable filing notes. */
export const TRIM_STEPS = [dropOldestToolDigest, trimDossier, trimUnreadable];
