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
    if (contract?.matchReason === "mismatch" || contract?.matchReason === "ambiguous") {
      // Not "IBKR has no such contract": the name must not be put aside for days over it.
      return {
        reason: `ibkr_identity_${contract.matchReason}`,
        conflicts: contract.conflicts,
      };
    }
    return {
      reason: contract?.pinnedTo ? "ibkr_contract_pinned_elsewhere" : "ibkr_contract_no_match",
    };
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
