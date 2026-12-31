import { resolveContractLotRules } from "../safety/contractLots.js";

/** Resolve a buy lot without guessing the increment when broker metadata is incomplete. */
export async function readContractLot(resolveInstrument, fetchContractInfo) {
  let contract;
  try {
    contract = await resolveInstrument();
  } catch {
    // The buy refusal logs this cause without including the raw gateway response.
    return { reason: "ibkr_contract_lookup_error" };
  }
  const conid = Number(contract?.conid);
  if (!Number.isFinite(conid) || conid <= 0) {
    const reason = contract?.pinnedTo
      ? "ibkr_contract_pinned_elsewhere"
      : contract?.matchReason || "ibkr_contract_no_match";
    const { conflicts, candidates } = contract || {};
    const compared = conflicts?.length || candidates?.length;
    return { reason, ...(compared ? { match: { conflicts, candidates } } : {}) };
  }
  let rules;
  try {
    rules = (await fetchContractInfo(conid, true))?.rules;
  } catch {
    // A rules fetch failure has the same disposition as missing rules: no buy lot.
    return { reason: "ibkr_lot_rules_unavailable" };
  }
  const increment = Number(rules?.sizeIncrement);
  if (
    !["number", "string"].includes(typeof rules?.sizeIncrement) ||
    !Number.isSafeInteger(increment) ||
    increment <= 0
  ) {
    return { reason: "ibkr_lot_rules_unavailable" };
  }
  return { ...resolveContractLotRules(rules), conid, source: "ibkr_contract_rules" };
}
