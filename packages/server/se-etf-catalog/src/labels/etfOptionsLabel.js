/**
 * Prospectus boilerplate that lists three or more derivative types a fund "may"
 * use, such as "may invest up to 20% of its assets in certain futures, options
 * and swap contracts" (iShares). It says nothing about an options strategy, so
 * it is removed before the bare "option(s)" check. Two-item phrases such as
 * "swaps and options" stay, because option-strategy funds describe themselves
 * that way.
 */
const DERIVATIVE_ITEM = String.raw`(?:futures|forwards?|options?|swaps?)(?:\s+(?:contracts?|agreements?))?`;
const DERIVATIVE_LIST_PATTERN = new RegExp(
  String.raw`\b${DERIVATIVE_ITEM}\s*,\s*${DERIVATIVE_ITEM}\s*,?\s*(?:and|or)\s+${DERIVATIVE_ITEM}\b`,
  "g"
);

/**
 * Detect options-based ETFs from category, name, index, and description.
 *
 * @param {Record<string, unknown>} ctx from buildEtfMatchContext
 */
export function matchesOptionsBasedEtf(ctx) {
  const category = String(ctx.etfCategory || "");
  if (/derivative|option/i.test(category)) {
    return true;
  }

  const text = [ctx.name, ctx.etfIndexName, ctx.etfDescription].filter(Boolean).join(" ");
  if (!text) {
    return false;
  }

  const lower = text.toLowerCase();

  if (
    /covered call|buy[\s-]?write|buywrite|option income|options income|options?[-\s]based|option[-\s]based|overwrite|overwritten|put write|call write|collar strategy|weekly options?|monthly options?|equity premium income|premium income|option strategy|options strategy|writing calls?|writes calls?|sell(?:ing)? calls?|option overlay|options overlay|defined outcome|0dte|zero[\s-]?day options?|enhanced income|income strategy.*option|option.*income strategy/.test(
      lower
    )
  ) {
    return true;
  }

  const withoutDerivativeLists = lower.replace(DERIVATIVE_LIST_PATTERN, " ");

  if (/\boptions\b/.test(withoutDerivativeLists)) {
    return true;
  }

  if (/\boption\b/.test(withoutDerivativeLists) && !/\boptional\b/.test(withoutDerivativeLists)) {
    return true;
  }

  return false;
}
