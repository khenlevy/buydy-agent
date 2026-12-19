/**
 * One company, many listings. Decides which listing is the company's main (primary)
 * stock, so the product shows it once and the agent buys only that one.
 *
 * Prod facts this rule is built on (fundamentals, 2026-12-16):
 * - 15,707 of 62,268 stock listings share an ISIN with another listing; most are German
 *   regional (F, STU, DU, MU, HM, HA) and LSE international (`0xxx.LSE`) copies.
 * - `General.PrimaryTicker` is always `CODE.EXCHANGE` and is set on 69% of stocks. In 91%
 *   of ISIN groups it names a member. A secondary line sometimes names itself (8HI.F),
 *   and it can name a symbol we do not sync, an OTC US line (NVSEF.US), or Tokyo as
 *   `.TSE` while our Tokyo rows end in `.T`.
 * - US ADRs carry no ISIN in fundamentals (1,919 of 2,268 US docs); LEI links them
 *   to the home line (ASML, BP, BHP, Nokia).
 *
 * Grouping (union of):
 *   - same ISIN;
 *   - same PrimaryTicker target, and the target itself when we hold it;
 *   - same LEI, only to join one US listing to non-US listings that share one ISIN
 *     (an ADR to its home line). Two US listings with one LEI are share classes
 *     (GOOG/GOOGL) and stay apart.
 * No fuzzy name matching: a wrong join would block a real company.
 *
 * Main listing of a group, first rule that decides:
 *   1. `primary_ticker`: the most-named PrimaryTicker target (OTC US targets never count).
 *      Ties go to the home market, then a listing we hold, then liquidity, then venue.
 *   2. `primary_not_synced`: the named main line is one we do not hold. Every member is
 *      then a secondary, unless one member trades on the company's home market and does
 *      not itself name another line; that member is the main one (`home_market`).
 *   3. `home_market`: nothing named: a listing on an exchange in the company's own
 *      country (CountryISO, else the ISIN prefix), the most liquid one.
 *   4. `liquidity` / `venue`: the most liquid listing; with no dollar volume, venue rank.
 * A group of one that names nothing else is `sole`.
 */
import {
  inferCountryIsoFromListing,
  listingExchangeFromSymbol,
  listingVenuePriority,
  normalizeCountryIso,
} from './listingExchange.js';

export const LISTING_ROLE_BASIS = Object.freeze({
  SOLE: 'sole',
  PRIMARY_TICKER: 'primary_ticker',
  PRIMARY_NOT_SYNCED: 'primary_not_synced',
  HOME_MARKET: 'home_market',
  LIQUIDITY: 'liquidity',
  VENUE: 'venue',
});

/** Most listings carried on one role, main listing first. */
export const LISTING_ROLE_MAX_LISTINGS = 12;

/**
 * PrimaryTicker suffixes that name an exchange we store under another suffix.
 * Prod: PrimaryTicker says `7203.TSE`; Tokyo rows are stored as `7203.T`.
 */
const PRIMARY_TICKER_SUFFIX_ALIASES = Object.freeze({
  TSE: Object.freeze(['T']),
  T: Object.freeze(['TSE']),
});

const ISIN_PATTERN = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
const LEI_PATTERN = /^[A-Z0-9]{20}$/;
/** US five-letter code ending F or Y: an OTC foreign ordinary or unsponsored ADR line. */
const OTC_US_SYMBOL = /^[A-Z]{4}[FY]\.US$/;

function upper(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

/** Valid ISIN in upper case, else ''. */
export function normalizeIsin(value) {
  const isin = upper(value);
  return ISIN_PATTERN.test(isin) ? isin : '';
}

function normalizeLei(value) {
  const lei = upper(value);
  return LEI_PATTERN.test(lei) ? lei : '';
}

/** `CODE.EXCHANGE` in upper case, else ''. A bare code cannot name one listing. */
export function normalizeListingSymbol(value) {
  const symbol = upper(value);
  const exchange = listingExchangeFromSymbol(symbol);
  if (!exchange || symbol.length <= exchange.length + 1) return '';
  return symbol;
}

/** True for an OTC US line (`NVSEF.US`): never a company's main listing. */
export function isOtcUsListingSymbol(symbol) {
  return OTC_US_SYMBOL.test(upper(symbol));
}

function finitePositive(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function cleanRow(row) {
  const symbol = normalizeListingSymbol(row?.symbol);
  if (!symbol) return null;
  const exchange = listingExchangeFromSymbol(symbol);
  const isin = normalizeIsin(row?.isin);
  return {
    symbol,
    exchange,
    isin,
    lei: normalizeLei(row?.lei),
    rawPrimaryTicker: normalizeListingSymbol(row?.primaryTicker),
    primaryTicker: '',
    countryIso:
      normalizeCountryIso(row?.countryIso) || (isin ? isin.slice(0, 2) : ''),
    listingCountryIso:
      normalizeCountryIso(row?.listingCountryIso) ||
      inferCountryIsoFromListing(exchange),
    adv: finitePositive(row?.adv),
  };
}

/** PrimaryTicker as a held symbol when an alias suffix matches one, else as written. */
function resolvePrimaryTicker(target, held) {
  if (!target || held.has(target)) return target;
  const exchange = listingExchangeFromSymbol(target);
  const code = target.slice(0, target.length - exchange.length - 1);
  for (const alias of PRIMARY_TICKER_SUFFIX_ALIASES[exchange] || []) {
    const candidate = `${code}.${alias}`;
    if (held.has(candidate)) return candidate;
  }
  return target;
}

function makeUnionFind() {
  const parent = new Map();
  const find = (key) => {
    if (!parent.has(key)) parent.set(key, key);
    let root = key;
    while (parent.get(root) !== root) root = parent.get(root);
    let node = key;
    while (parent.get(node) !== root) {
      const next = parent.get(node);
      parent.set(node, root);
      node = next;
    }
    return root;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    // The smaller key is the root, so grouping never depends on input order.
    if (ra < rb) parent.set(rb, ra);
    else parent.set(ra, rb);
  };
  return { find, union };
}

/** LEI joins: one US listing to the non-US listings of one ISIN. Anything else is ambiguous. */
function leiJoins(rows) {
  const byLei = new Map();
  for (const row of rows) {
    if (!row.lei) continue;
    if (!byLei.has(row.lei)) byLei.set(row.lei, []);
    byLei.get(row.lei).push(row);
  }
  const joins = [];
  for (const members of byLei.values()) {
    const us = members.filter((row) => row.listingCountryIso === 'US');
    const other = members.filter((row) => row.listingCountryIso !== 'US');
    if (us.length !== 1 || other.length === 0) continue;
    const isins = new Set(other.map((row) => row.isin).filter(Boolean));
    if (isins.size > 1) continue;
    for (const row of other) joins.push([us[0].symbol, row.symbol]);
  }
  return joins;
}

/**
 * Listings grouped by company. Duplicate symbols keep the first row.
 *
 * @param {Array<object>} rows
 * @returns {Array<Array<object>>} cleaned rows per company, each sorted by symbol
 */
export function groupIssuerListings(rows) {
  const bySymbol = new Map();
  for (const raw of Array.isArray(rows) ? rows : []) {
    const row = cleanRow(raw);
    if (row && !bySymbol.has(row.symbol)) bySymbol.set(row.symbol, row);
  }
  const held = new Set(bySymbol.keys());
  const symbols = [...held].sort();
  const { find, union } = makeUnionFind();
  for (const symbol of symbols) {
    const row = bySymbol.get(symbol);
    row.primaryTicker = resolvePrimaryTicker(row.rawPrimaryTicker, held);
    find(`s:${symbol}`);
    if (row.isin) union(`s:${symbol}`, `i:${row.isin}`);
    if (row.primaryTicker && row.primaryTicker !== symbol) {
      union(`s:${symbol}`, `p:${row.primaryTicker}`);
      if (held.has(row.primaryTicker))
        union(`s:${symbol}`, `s:${row.primaryTicker}`);
    }
  }
  for (const [a, b] of leiJoins(
    symbols.map((symbol) => bySymbol.get(symbol)),
  )) {
    union(`s:${a}`, `s:${b}`);
  }
  const groups = new Map();
  for (const symbol of symbols) {
    const root = find(`s:${symbol}`);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(bySymbol.get(symbol));
  }
  return [...groups.values()];
}

function byLiquidityThenVenue(a, b) {
  const advDiff = (b.adv ?? 0) - (a.adv ?? 0);
  if (advDiff !== 0) return advDiff;
  const venueDiff =
    listingVenuePriority(b.exchange) - listingVenuePriority(a.exchange);
  if (venueDiff !== 0) return venueDiff;
  return a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0;
}

/** The company's country: the most common CountryISO (or ISIN prefix) among members. */
function issuerCountry(group) {
  const counts = new Map();
  for (const row of group) {
    if (row.countryIso)
      counts.set(row.countryIso, (counts.get(row.countryIso) || 0) + 1);
  }
  let best = '';
  let bestCount = 0;
  for (const [iso, count] of [...counts.entries()].sort()) {
    if (count > bestCount) {
      best = iso;
      bestCount = count;
    }
  }
  return best;
}

function listingCountryOf(symbol, rowsBySymbol) {
  const row = rowsBySymbol.get(symbol);
  if (row) return row.listingCountryIso;
  return inferCountryIsoFromListing(listingExchangeFromSymbol(symbol));
}

/** Most-named PrimaryTicker target; ties to home market, then held, then liquidity/venue. */
function votedTarget(group, rowsBySymbol, country) {
  const votes = new Map();
  for (const row of group) {
    const target = row.primaryTicker;
    if (!target || isOtcUsListingSymbol(target)) continue;
    votes.set(target, (votes.get(target) || 0) + 1);
  }
  if (!votes.size) return null;
  const top = Math.max(...votes.values());
  const tied = [...votes.entries()]
    .filter(([, n]) => n === top)
    .map(([target]) => target);
  const rank = (target) => ({
    home: country && listingCountryOf(target, rowsBySymbol) === country ? 1 : 0,
    held: rowsBySymbol.has(target) ? 1 : 0,
  });
  tied.sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (rb.home !== ra.home) return rb.home - ra.home;
    if (rb.held !== ra.held) return rb.held - ra.held;
    if (ra.held && rb.held)
      return byLiquidityThenVenue(rowsBySymbol.get(a), rowsBySymbol.get(b));
    return a < b ? -1 : a > b ? 1 : 0;
  });
  return tied[0];
}

/**
 * The main listing of one company group (cleaned rows from {@link groupIssuerListings}).
 *
 * @param {Array<object>} group
 * @returns {{ primarySymbol: string, held: boolean, basis: string }|null}
 */
export function pickPrimaryListing(group) {
  if (!Array.isArray(group) || group.length === 0) return null;
  const rowsBySymbol = new Map(group.map((row) => [row.symbol, row]));
  const country = issuerCountry(group);
  const target = votedTarget(group, rowsBySymbol, country);

  if (target && rowsBySymbol.has(target)) {
    const sole = group.length === 1;
    return {
      primarySymbol: target,
      held: true,
      basis: sole ? LISTING_ROLE_BASIS.SOLE : LISTING_ROLE_BASIS.PRIMARY_TICKER,
    };
  }

  const home = country
    ? group.filter((row) => row.listingCountryIso === country)
    : [];
  if (target) {
    // The named main line is not synced. A home-market member that names no other
    // line is still the main one (a renamed ticker: 9PU.F names GLC.WAR, DMG.WAR is held).
    const homeUnclaimed = home.filter(
      (row) => !row.primaryTicker || row.primaryTicker === row.symbol,
    );
    if (homeUnclaimed.length) {
      return {
        primarySymbol: [...homeUnclaimed].sort(byLiquidityThenVenue)[0].symbol,
        held: true,
        basis: LISTING_ROLE_BASIS.HOME_MARKET,
      };
    }
    return {
      primarySymbol: target,
      held: false,
      basis: LISTING_ROLE_BASIS.PRIMARY_NOT_SYNCED,
    };
  }

  if (group.length === 1) {
    return {
      primarySymbol: group[0].symbol,
      held: true,
      basis: LISTING_ROLE_BASIS.SOLE,
    };
  }
  if (home.length) {
    return {
      primarySymbol: [...home].sort(byLiquidityThenVenue)[0].symbol,
      held: true,
      basis: LISTING_ROLE_BASIS.HOME_MARKET,
    };
  }
  const anyAdv = group.some((row) => row.adv != null);
  return {
    primarySymbol: [...group].sort(byLiquidityThenVenue)[0].symbol,
    held: true,
    basis: anyAdv ? LISTING_ROLE_BASIS.LIQUIDITY : LISTING_ROLE_BASIS.VENUE,
  };
}

/**
 * Stored role of one listing (`metrics.listingRole`).
 *
 * @typedef {{
 *   isPrimary: boolean,
 *   primarySymbol: string,
 *   primaryHeld: boolean,
 *   basis: string,
 *   issuerIsin: string|null,
 *   listings: string[],
 * }} ListingRole
 */

/**
 * Role of every listing: the company's main listing, and the others.
 *
 * @param {Array<{ symbol: string, isin?: string, lei?: string, primaryTicker?: string,
 *   countryIso?: string, listingCountryIso?: string, adv?: number }>} rows every live stock listing
 * @returns {Map<string, ListingRole>} keyed by upper-case symbol
 */
export function buildListingRoles(rows) {
  const roles = new Map();
  for (const group of groupIssuerListings(rows)) {
    const picked = pickPrimaryListing(group);
    if (!picked) continue;
    const { primarySymbol } = picked;
    const primaryRow = group.find((row) => row.symbol === primarySymbol);
    const issuerIsin =
      primaryRow?.isin || group.map((row) => row.isin).find(Boolean) || null;
    const others = group
      .filter((row) => row.symbol !== primarySymbol)
      .sort(byLiquidityThenVenue)
      .map((row) => row.symbol);
    const listings = [primarySymbol, ...others].slice(
      0,
      LISTING_ROLE_MAX_LISTINGS,
    );
    for (const row of group) {
      roles.set(row.symbol, {
        isPrimary: row.symbol === primarySymbol,
        primarySymbol,
        primaryHeld: picked.held,
        basis: picked.basis,
        issuerIsin,
        listings,
      });
    }
  }
  return roles;
}

function roleOf(holder) {
  if (!holder || typeof holder !== 'object') return null;
  if ('listingRole' in holder) return holder.listingRole || null;
  return holder;
}

/**
 * True only when a stored role says this listing duplicates the company's main listing.
 * No role, or an unreadable one, is not a secondary.
 *
 * @param {object|null|undefined} holder a role, or a row carrying `listingRole`
 */
export function isSecondaryListing(holder) {
  const role = roleOf(holder);
  return Boolean(
    role &&
      role.isPrimary === false &&
      typeof role.primarySymbol === 'string' &&
      role.primarySymbol,
  );
}

/**
 * The listing to trade for `symbol`: the main listing when this one is a secondary,
 * else `symbol` itself.
 *
 * @param {string} symbol
 * @param {object|null|undefined} holder a role, or a row carrying `listingRole`
 */
export function preferredListingSymbol(symbol, holder) {
  const role = roleOf(holder);
  if (isSecondaryListing(role)) return upper(role.primarySymbol);
  return upper(symbol);
}
