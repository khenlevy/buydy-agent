import fs from "node:fs";
import path from "node:path";
import { AGENT_PROFILES, AGENT_STORAGE_ROOT, LEGACY_ENV_PROFILE } from "./agentProfiles.js";
import { isSourceCheckout } from "./agentHome.js";
import { customerDataHome } from "./customerInstallPaths.js";
import { AgentProfileError, resolveAgentProfile } from "./resolveAgentProfile.js";

/** `<repo>/logs/agent-trader/<profile>`: every file the profile writes lives under it. */
export function agentStorageDir(profile, repoRoot) {
  return path.join(repoRoot, AGENT_STORAGE_ROOT, profile.storageSubdir);
}

/** Pre-profile dir: every profile wrote here until 2026-12-10. */
export function legacyAgentStorageDir(repoRoot) {
  return path.join(repoRoot, AGENT_STORAGE_ROOT);
}

/**
 * The env keys the rest of the agent reads, derived from the profile. Boot writes them once;
 * any value already in env for these keys is overwritten, so a shell or launchd plist cannot
 * point one profile at another's storage, owner scope or ledger.
 */
/** Loopback trace page port for the profile named in `env.AGENT_PROFILE`. */
export function agentTracePort(env = process.env) {
  return resolveAgentProfile(env).tracePort;
}

export function agentProfileRuntimeEnv(profile, repoRoot) {
  const storageDir = agentStorageDir(profile, repoRoot);
  return {
    AGENT_PROFILE: profile.name,
    AGENT_ENV_PROFILE:
      profile.stage === "prod" ? LEGACY_ENV_PROFILE.production : LEGACY_ENV_PROFILE.dev,
    AGENT_BROKER_MODE: profile.brokerMode,
    AGENT_AUDIT_LOG_DIR: storageDir,
    IBKR_SELF_HEAL_LOG_DIR: storageDir,
    AGENT_PAPER_LEDGER_FILE: path.join(storageDir, "paper-ledger.json"),
    AGENT_TRACE_PORT: String(profile.tracePort),
    ...(profile.ibkrTradingMode ? { IBKR_TRADING_MODE: profile.ibkrTradingMode } : {}),
  };
}

/**
 * The storage dir a reader (trace CLI, heal scan) opens: the named profile's, else live once it
 * was split, else the legacy root. `profile` is null for the legacy root. The owner's live agent is
 * a client install, so from the repo checkout `live` reads that install (`client: true`).
 * @param {string} repoRoot
 * @param {string} [name] sim | paper | live
 */
export function resolveReadStorage(repoRoot, name, fsImpl = fs) {
  const asked = String(name || "")
    .trim()
    .toLowerCase();
  const profile = asked ? AGENT_PROFILES[asked] : AGENT_PROFILES.live;
  if (!profile) {
    throw new AgentProfileError(
      "agent_profile_unknown",
      `"${asked}" is not a profile (sim, paper, live).`
    );
  }
  if (profile.name === "live" && isSourceCheckout(repoRoot)) {
    // An install keeps its one profile's files directly in the storage root.
    const clientDir = path.join(customerDataHome(), AGENT_STORAGE_ROOT);
    if (fsImpl.existsSync(path.join(clientDir, "book.json"))) {
      return { profile, dir: clientDir, legacy: false, client: true };
    }
  }
  const dir = agentStorageDir(profile, repoRoot);
  if (fsImpl.existsSync(dir)) return { profile, dir, legacy: false };
  if (asked && asked !== "live") return { profile, dir, legacy: false };
  return { profile: null, dir: legacyAgentStorageDir(repoRoot), legacy: true };
}

/** State files whose content belongs to one account; they decide whether storage was split. */
export const AGENT_ACCOUNT_STATE_FILES = Object.freeze(["book.json", "transactions.json"]);

/**
 * Refuses a start whose storage dir is empty while the legacy dir still holds that account's
 * state: starting anyway would lose the book, cooldowns and transaction history. The fix is
 * `yarn agent:profile:split --profile <name> --apply`.
 */
export function assertAgentStorageReady(profile, repoRoot, accountId, fsImpl = fs) {
  const dir = agentStorageDir(profile, repoRoot);
  if (fsImpl.existsSync(path.join(dir, "book.json"))) return dir;
  const legacyBook = readJson(path.join(legacyAgentStorageDir(repoRoot), "book.json"), fsImpl);
  const legacyAccount = String(legacyBook?.source?.accountId || "");
  const legacyMode = String(legacyBook?.source?.brokerMode || "");
  const sameAccount =
    profile.accountKind === "none"
      ? legacyMode === profile.brokerMode
      : legacyAccount && legacyAccount === String(accountId || "");
  if (sameAccount) {
    throw new AgentProfileError(
      "agent_storage_not_split",
      `Profile ${profile.name} has no state in ${dir}, but ${AGENT_STORAGE_ROOT}/book.json belongs to it. Run: yarn agent:profile:split --profile ${profile.name} --apply`,
      { profile: profile.name, dir }
    );
  }
  return dir;
}

function readJson(file, fsImpl) {
  try {
    return JSON.parse(fsImpl.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}
