import { upperText } from "../../shared/text.js";

const DEFAULT_DEEP_DIVE_SECTIONS = ["profile", "listing", "metrics", "valuation", "technicals"];
const MAX_DEEP_DIVE_SYMBOLS = 40;

function companiesFromPayload(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.companies)) return payload.companies;
  return payload ? [payload] : [];
}

export function pickCompanyFromDeepDive(payload, symbol) {
  const list = companiesFromPayload(payload);
  const want = upperText(symbol);
  const found = list.find((row) => upperText(row?.symbol || row?.company?.symbol) === want);
  if (found) return found;
  if (!want && list.length === 1) return list[0];
  return null;
}

export async function loadCompaniesFromDeepDive(
  provider,
  symbols,
  sections = DEFAULT_DEEP_DIVE_SECTIONS
) {
  if (!provider || typeof provider.getCompanyDeepDive !== "function") return [];
  const unique = [
    ...new Set((Array.isArray(symbols) ? symbols : [symbols]).map(upperText).filter(Boolean)),
  ].slice(0, MAX_DEEP_DIVE_SYMBOLS);
  if (!unique.length) return [];
  const payload = await provider.getCompanyDeepDive({
    symbols: unique,
    sections,
  });
  if (Array.isArray(payload)) return payload;
  return Array.isArray(payload?.companies) ? payload.companies : [];
}

export async function loadSingleCompanyFromDeepDive(provider, symbol, sections) {
  const companies = await loadCompaniesFromDeepDive(provider, [symbol], sections);
  return pickCompanyFromDeepDive({ companies }, symbol);
}
