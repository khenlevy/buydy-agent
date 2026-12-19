// Main-listing rule. Every fixture below is a real prod shape (fundamentals, 2026-12-16):
// symbol, General.ISIN, General.PrimaryTicker, General.CountryISO, General.LEI.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LISTING_ROLE_BASIS,
  buildListingRoles,
  isOtcUsListingSymbol,
  isSecondaryListing,
  normalizeListingSymbol,
  preferredListingSymbol,
} from '../../src/issuerListings.js';
import { dedupeCompaniesByIsin } from '../../src/listingExchange.js';

function role(roles, symbol) {
  const value = roles.get(symbol);
  assert.ok(value, `role for ${symbol}`);
  return value;
}

test('Indonesian bank: the Jakarta line is main, Frankfurt and Stuttgart copies are secondary', () => {
  const roles = buildListingRoles([
    { symbol: 'BBCA.JK', isin: 'ID1000109507', primaryTicker: 'BBCA.JK', countryIso: 'ID', listingCountryIso: 'ID' },
    { symbol: 'BZG2.STU', isin: 'ID1000109507', primaryTicker: 'BBCA.JK', countryIso: 'ID', listingCountryIso: 'DE' },
    { symbol: 'BZG2.F', isin: 'ID1000109507', primaryTicker: 'BBCA.JK', countryIso: 'ID', listingCountryIso: 'DE' },
  ]);
  assert.equal(role(roles, 'BBCA.JK').isPrimary, true);
  assert.equal(role(roles, 'BBCA.JK').basis, LISTING_ROLE_BASIS.PRIMARY_TICKER);
  for (const symbol of ['BZG2.STU', 'BZG2.F']) {
    assert.equal(role(roles, symbol).isPrimary, false);
    assert.equal(role(roles, symbol).primarySymbol, 'BBCA.JK');
  }
  assert.equal(role(roles, 'BZG2.F').listings[0], 'BBCA.JK');
  assert.equal(role(roles, 'BZG2.F').issuerIsin, 'ID1000109507');
});

test('Shell: the Amsterdam line is secondary even when the London main line has no metrics', () => {
  const roles = buildListingRoles([
    { symbol: 'SHEL.LSE', isin: 'GB00BP6MXD84', primaryTicker: 'SHEL.LSE', countryIso: 'GB', listingCountryIso: 'GB' },
    { symbol: 'SHELL.AS', isin: 'GB00BP6MXD84', primaryTicker: 'SHEL.LSE', countryIso: 'GB', listingCountryIso: 'NL', adv: 9e7 },
  ]);
  assert.equal(role(roles, 'SHELL.AS').isPrimary, false);
  assert.equal(role(roles, 'SHELL.AS').primarySymbol, 'SHEL.LSE');
});

test('Haidilao: a Frankfurt line that names itself still loses to Hong Kong on liquidity', () => {
  const roles = buildListingRoles([
    { symbol: '8HI.F', isin: 'KYG4290A1013', primaryTicker: '8HI.F', countryIso: 'CN', listingCountryIso: 'DE', adv: 2e4 },
    { symbol: '6862.HK', isin: 'KYG4290A1013', primaryTicker: '6862.HK', countryIso: 'CN', listingCountryIso: 'HK', adv: 4e7 },
  ]);
  assert.equal(role(roles, '8HI.F').isPrimary, false);
  assert.equal(role(roles, '8HI.F').primarySymbol, '6862.HK');
});

test('three lines that each name themselves, no dollar volume: venue rank picks Hong Kong', () => {
  const roles = buildListingRoles([
    { symbol: '1398.HK', isin: 'CNE1000003G1', primaryTicker: '1398.HK', countryIso: 'CN' },
    { symbol: 'ICK.STU', isin: 'CNE1000003G1', primaryTicker: 'ICK.STU', countryIso: 'CN' },
    { symbol: 'ICK.F', isin: 'CNE1000003G1', primaryTicker: 'ICK.F', countryIso: 'CN' },
  ]);
  assert.equal(role(roles, '1398.HK').isPrimary, true);
  assert.equal(role(roles, 'ICK.F').primarySymbol, '1398.HK');
  assert.equal(role(roles, 'ICK.STU').primarySymbol, '1398.HK');
});

test('Nokia: Stockholm is secondary to Helsinki', () => {
  const rows = ['NOKIA.HE', 'NOKIA.ST', '0HAF.LSE', 'NOA3.XETRA', 'NOA3.F'].map((symbol) => ({
    symbol,
    isin: 'FI0009000681',
    primaryTicker: 'NOKIA.HE',
    countryIso: 'FI',
  }));
  const roles = buildListingRoles(rows);
  assert.equal(role(roles, 'NOKIA.HE').isPrimary, true);
  for (const symbol of ['NOKIA.ST', '0HAF.LSE', 'NOA3.XETRA', 'NOA3.F']) {
    assert.equal(isSecondaryListing(role(roles, symbol)), true, symbol);
  }
});

test('Toyota: PrimaryTicker 7203.TSE resolves to the stored 7203.T row', () => {
  const roles = buildListingRoles([
    { symbol: '7203.T', primaryTicker: '' },
    { symbol: 'TOM.DU', isin: 'JP3633400001', primaryTicker: '7203.TSE', countryIso: 'JP' },
    { symbol: 'TYT.LSE', isin: 'JP3633400001', primaryTicker: '7203.TSE', countryIso: 'JP' },
  ]);
  assert.equal(role(roles, 'TOM.DU').primarySymbol, '7203.T');
  assert.equal(role(roles, 'TOM.DU').primaryHeld, true);
  assert.equal(role(roles, '7203.T').isPrimary, true);
});

test('main line not synced: Shin-Etsu copies are secondary and nothing in the group is buyable', () => {
  const roles = buildListingRoles([
    { symbol: 'SEH.STU', isin: 'JP3371200001', primaryTicker: '4063.TSE', countryIso: 'JP', listingCountryIso: 'DE' },
    { symbol: 'SEH.F', isin: 'JP3371200001', primaryTicker: '4063.TSE', countryIso: 'JP', listingCountryIso: 'DE' },
  ]);
  for (const symbol of ['SEH.STU', 'SEH.F']) {
    assert.equal(role(roles, symbol).isPrimary, false);
    assert.equal(role(roles, symbol).primarySymbol, '4063.TSE');
    assert.equal(role(roles, symbol).primaryHeld, false);
    assert.equal(role(roles, symbol).basis, LISTING_ROLE_BASIS.PRIMARY_NOT_SYNCED);
  }
});

test('a renamed main ticker does not demote the home listing (9PU.F names GLC.WAR, DMG.WAR is held)', () => {
  const roles = buildListingRoles([
    { symbol: 'DMG.WAR', isin: 'PLGLBLC00011', primaryTicker: null, countryIso: 'PL', listingCountryIso: 'PL' },
    { symbol: '9PU.F', isin: 'PLGLBLC00011', primaryTicker: 'GLC.WAR', countryIso: 'PL', listingCountryIso: 'DE' },
  ]);
  assert.equal(role(roles, 'DMG.WAR').isPrimary, true);
  assert.equal(role(roles, 'DMG.WAR').basis, LISTING_ROLE_BASIS.HOME_MARKET);
  assert.equal(role(roles, '9PU.F').primarySymbol, 'DMG.WAR');
});

test('no PrimaryTicker anywhere: the home-market listing is main (CountryISO missing, ISIN prefix used)', () => {
  const roles = buildListingRoles([
    { symbol: 'RATO-A.ST', isin: 'SE0000111940', listingCountryIso: 'SE' },
    { symbol: 'RAZC.F', isin: 'SE0000111940', listingCountryIso: 'DE', adv: 5e6 },
  ]);
  assert.equal(role(roles, 'RATO-A.ST').isPrimary, true);
  assert.equal(role(roles, 'RAZC.F').primarySymbol, 'RATO-A.ST');
});

test('US ADR without ISIN joins its home line by LEI: ASML.AS is main', () => {
  const lei = '724500Y6DUVHQD6OXN27';
  const roles = buildListingRoles([
    { symbol: 'ASML.US', isin: '', lei, primaryTicker: 'ASML.US', countryIso: 'US', listingCountryIso: 'US', adv: 2e9 },
    { symbol: 'ASML.AS', isin: 'NL0010273215', lei, primaryTicker: 'ASML.AS', countryIso: 'NL', listingCountryIso: 'NL', adv: 1e9 },
  ]);
  assert.equal(role(roles, 'ASML.AS').isPrimary, true);
  assert.equal(role(roles, 'ASML.US').primarySymbol, 'ASML.AS');
});

test('BHP ADR names the Australian line', () => {
  const roles = buildListingRoles([
    { symbol: 'BHP.US', primaryTicker: 'BHP.AU', countryIso: 'US', listingCountryIso: 'US' },
    { symbol: 'BHP.AU', isin: 'AU000000BHP4', primaryTicker: 'BHP.AU', countryIso: 'AU', listingCountryIso: 'AU' },
  ]);
  assert.equal(role(roles, 'BHP.US').primarySymbol, 'BHP.AU');
});

test('two US share classes with one LEI stay two companies', () => {
  const lei = '5493006MHB84DD0ZWV18';
  const roles = buildListingRoles([
    { symbol: 'GOOGL.US', lei, primaryTicker: 'GOOGL.US', listingCountryIso: 'US' },
    { symbol: 'GOOG.US', lei, primaryTicker: 'GOOG.US', listingCountryIso: 'US' },
    { symbol: 'ABEA.F', isin: 'US02079K3059', lei, primaryTicker: 'GOOGL.US', listingCountryIso: 'DE' },
  ]);
  assert.equal(role(roles, 'GOOGL.US').isPrimary, true);
  assert.equal(role(roles, 'GOOG.US').isPrimary, true);
  assert.equal(role(roles, 'ABEA.F').primarySymbol, 'GOOGL.US');
});

test('an OTC US target never wins; listings naming it still group together', () => {
  const roles = buildListingRoles([
    { symbol: 'NOTA.STU', primaryTicker: 'NVSEF.US', countryIso: 'CH', listingCountryIso: 'DE' },
    { symbol: 'NOTA.F', primaryTicker: 'NVSEF.US', countryIso: 'CH', listingCountryIso: 'DE', adv: 1e5 },
  ]);
  assert.equal(role(roles, 'NOTA.F').isPrimary, true);
  assert.equal(role(roles, 'NOTA.STU').primarySymbol, 'NOTA.F');
  assert.equal(isOtcUsListingSymbol('NVSEF.US'), true);
  assert.equal(isOtcUsListingSymbol('ASML.US'), false);
});

test('a company listed once is primary; bad input rows are ignored; order does not matter', () => {
  const rows = [
    { symbol: 'TEL.OL', isin: 'NO0010063308', primaryTicker: 'TEL.OL', countryIso: 'NO' },
    { symbol: 'NODOT' },
    { symbol: '' },
    null,
  ];
  const roles = buildListingRoles(rows);
  assert.equal(roles.size, 1);
  assert.equal(role(roles, 'TEL.OL').isPrimary, true);
  assert.equal(role(roles, 'TEL.OL').basis, LISTING_ROLE_BASIS.SOLE);
  assert.deepEqual(role(roles, 'TEL.OL').listings, ['TEL.OL']);

  const nokia = ['NOKIA.ST', 'NOKIA.HE', 'NOA3.F'].map((symbol) => ({
    symbol,
    isin: 'FI0009000681',
    primaryTicker: 'NOKIA.HE',
  }));
  const forward = buildListingRoles(nokia);
  const backward = buildListingRoles([...nokia].reverse());
  for (const symbol of ['NOKIA.ST', 'NOKIA.HE', 'NOA3.F']) {
    assert.deepEqual(forward.get(symbol), backward.get(symbol));
  }
});

test('helpers: secondary detection and the symbol to trade', () => {
  const secondary = { isPrimary: false, primarySymbol: 'NOKIA.HE' };
  assert.equal(isSecondaryListing(secondary), true);
  assert.equal(isSecondaryListing({ listingRole: secondary }), true);
  assert.equal(isSecondaryListing({ listingRole: null }), false);
  assert.equal(isSecondaryListing(null), false);
  assert.equal(isSecondaryListing({ isPrimary: true, primarySymbol: 'NOKIA.HE' }), false);
  assert.equal(preferredListingSymbol('nokia.st', secondary), 'NOKIA.HE');
  assert.equal(preferredListingSymbol('nokia.he', null), 'NOKIA.HE');
  assert.equal(normalizeListingSymbol(' asml.as '), 'ASML.AS');
  assert.equal(normalizeListingSymbol('ASML'), '');
});

test('heatmap dedupe keeps the main listing even when a copy has more cells', () => {
  const picked = dedupeCompaniesByIsin([
    {
      symbol: 'NOKIA.ST',
      isin: 'FI0009000681',
      raw: { a: 1, b: 2, c: 3 },
      listingRole: { isPrimary: false, primarySymbol: 'NOKIA.HE' },
    },
    {
      symbol: 'NOKIA.HE',
      isin: 'FI0009000681',
      raw: { a: 1 },
      listingRole: { isPrimary: true, primarySymbol: 'NOKIA.HE' },
    },
  ]);
  assert.deepEqual(
    picked.map((row) => row.symbol),
    ['NOKIA.HE'],
  );
});
