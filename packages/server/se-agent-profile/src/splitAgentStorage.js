/**
 * One-time split of the pre-profile dir `logs/agent-trader/` into `logs/agent-trader/<profile>/`.
 * Copies only; the legacy files stay where they are, so deleting the profile dir undoes it.
 * Rows that cannot be told apart by account (unstamped transactions, cooldowns, intents) are
 * kept only when they are newer than `since` (the profile's cutover time).
 */
import fs from "node:fs";
import path from "node:path";
import { agentStorageDir, legacyAgentStorageDir } from "./agentProfileRuntime.js";
import { AgentProfileError } from "./resolveAgentProfile.js";

/** Files of processes every profile shares (Ollama, the IBKR gateway): never copied. */
const PROCESS_SHARED = [
  /^ollama\./,
  /^ibkr-gateway\./,
  /^ibkr-login-hold\.json$/,
  /^\.log-rotation\.json$/,
];
const DATED_LOG = /-(\d{4}-\d{2}-\d{2})\.log(\.\d+)?$/;

const atOrAfter = (iso, since) => typeof iso === "string" && iso >= since;

function filterTransactions(rows, { accountId, since }) {
  const keep = (row) => (row?.accountId ? row.accountId === accountId : atOrAfter(row?.at, since));
  const kept = rows.filter(keep);
  return { value: kept, kept: kept.length, dropped: rows.length - kept.length };
}

function filterEntriesObject(entries, field, since) {
  const out = {};
  let dropped = 0;
  for (const [key, entry] of Object.entries(entries || {})) {
    if (atOrAfter(entry?.[field], since)) out[key] = entry;
    else dropped += 1;
  }
  return { value: out, kept: Object.keys(out).length, dropped };
}

/** How one legacy file goes into the profile dir: `copy`, `filter` (with the new content) or `skip`. */
function planFile(name, raw, ctx) {
  const { profile, since, accountId } = ctx;
  if (PROCESS_SHARED.some((re) => re.test(name)))
    return { action: "skip", reason: "process_shared" };
  if (name === "paper-ledger.json" && profile.brokerMode !== "paper-local") {
    return { action: "skip", reason: "simulated_ledger_not_this_profile" };
  }
  const dated = name.match(DATED_LOG);
  if (dated) {
    return dated[1] >= since.slice(0, 10)
      ? { action: "copy" }
      : { action: "skip", reason: "log_before_cutover" };
  }
  const json = () => JSON.parse(raw);
  if (name === "book.json") {
    const source = json()?.source || {};
    const mine =
      profile.accountKind === "none"
        ? source.brokerMode === profile.brokerMode
        : source.accountId === accountId;
    return mine ? { action: "copy" } : { action: "skip", reason: "book_of_another_account" };
  }
  if (name === "transactions.json") {
    const parsed = json();
    const rows = Array.isArray(parsed) ? parsed : parsed?.transactions || [];
    const r = filterTransactions(rows, { accountId, since });
    return { action: "filter", content: r.value, kept: r.kept, dropped: r.dropped };
  }
  if (name === "sale-cooldowns.json") {
    const r = filterEntriesObject(json()?.entries, "soldAt", since);
    return { action: "filter", content: { entries: r.value }, kept: r.kept, dropped: r.dropped };
  }
  if (name === "pending-orders.json") {
    const intents = json()?.intents || [];
    const kept = intents.filter((i) => atOrAfter(i?.writtenAt, since));
    return {
      action: "filter",
      content: { intents: kept },
      kept: kept.length,
      dropped: intents.length - kept.length,
    };
  }
  if (name === "open-market-buys-day.json") {
    const buys = json()?.buys || [];
    return buys.some((b) => atOrAfter(b?.at, since))
      ? { action: "copy" }
      : { action: "skip", reason: "before_cutover" };
  }
  return { action: "copy" };
}

/**
 * @param {{ profile: object, repoRoot: string, accountId?: string, since: string, fsImpl?: typeof fs }} opts
 */
export function planAgentStorageSplit({ profile, repoRoot, accountId = "", since, fsImpl = fs }) {
  if (!since || Number.isNaN(Date.parse(since))) {
    throw new AgentProfileError("split_since_required", "--since <ISO cutover time> is required.");
  }
  if (profile.accountKind !== "none" && !accountId) {
    throw new AgentProfileError(
      "ibkr_account_missing",
      `Profile ${profile.name} needs IBKR_ACCOUNT_ID.`
    );
  }
  const sinceIso = new Date(since).toISOString();
  const from = legacyAgentStorageDir(repoRoot);
  const to = agentStorageDir(profile, repoRoot);
  const files = fsImpl
    .readdirSync(from, { withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => d.name)
    .sort();
  const items = files.map((name) => {
    const needsContent = /\.json$/.test(name);
    const raw = needsContent ? fsImpl.readFileSync(path.join(from, name), "utf8") : "";
    try {
      return { name, ...planFile(name, raw, { profile, since: sinceIso, accountId }) };
    } catch (err) {
      return {
        name,
        action: "skip",
        reason: "unreadable_json",
        error: String(err?.message ?? err),
      };
    }
  });
  return { profile: profile.name, from, to, since: sinceIso, items };
}

/** Writes the plan. Refuses when the profile dir already holds a book (never overwrites). */
export function applyAgentStorageSplit(plan, fsImpl = fs) {
  if (fsImpl.existsSync(path.join(plan.to, "book.json"))) {
    throw new AgentProfileError(
      "split_target_not_empty",
      `${plan.to} already has book.json; the split already ran.`
    );
  }
  fsImpl.mkdirSync(plan.to, { recursive: true });
  let written = 0;
  for (const item of plan.items) {
    const target = path.join(plan.to, item.name);
    if (item.action === "copy") fsImpl.copyFileSync(path.join(plan.from, item.name), target);
    else if (item.action === "filter") {
      fsImpl.writeFileSync(target, `${JSON.stringify(item.content, null, 2)}\n`);
    } else continue;
    written += 1;
  }
  return { written, to: plan.to };
}
