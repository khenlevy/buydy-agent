// Pure research-pass checkpoint and cursor shapes, shared by the memory and Mongo stores.

export function emptyCheckpoint(symbol = null) {
  return {
    passId: null,
    status: "finished",
    symbol,
    shownFingerprints: [],
    lastTool: null,
    lastAction: null,
    lastState: null,
    lastSummary: null,
  };
}

export function emptyCursor() {
  return {
    endedFingerprint: null,
    nextSymbol: null,
    checkpoint: emptyCheckpoint(),
  };
}

/** A fresh open checkpoint for a new pass. */
export function openedCheckpoint({ passId, symbol }) {
  return { ...emptyCheckpoint(symbol), passId, status: "open", symbol: symbol || null };
}

/** The open checkpoint after a result was shown: adds its fingerprint and records the last step. */
export function shownCheckpoint(current, progress) {
  const base =
    current?.status === "open" ? current : { ...emptyCheckpoint(progress.symbol), status: "open" };
  const shown = new Set(base.shownFingerprints || []);
  if (progress.fingerprint) shown.add(progress.fingerprint);
  return {
    ...base,
    status: "open",
    symbol: progress.symbol || base.symbol || null,
    shownFingerprints: [...shown],
    lastTool: progress.tool || null,
    lastAction: progress.action || null,
    lastState: progress.state || null,
    lastSummary: progress.summary || null,
  };
}

export function finishedCheckpoint(current) {
  return { ...(current || emptyCheckpoint()), status: "finished" };
}
