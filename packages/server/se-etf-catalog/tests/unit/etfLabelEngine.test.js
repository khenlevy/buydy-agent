import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEtfLabels,
  etfHasAllLabels,
  etfHasNoneOfLabels,
  getEtfLabelById,
} from '../../src/labels/etfLabelEngine.js';

describe('etfLabelEngine', () => {
  it('tags SPY-like fundamentals with US and equity labels', () => {
    const fundamentals = {
      General: { Category: 'Large Blend' },
      ETF_Data: {
        Index_Name: 'S&P 500 Index',
        Company_Name: 'State Street Investment Management',
        Asset_Allocation: {
          'Stock US': { 'Net_Assets_%': '99.5' },
        },
        World_Regions: {
          'North America': { 'Equity_%': '99.6' },
        },
        Market_Capitalisation: {
          Mega: '47',
          Big: '34',
        },
      },
    };

    const labels = computeEtfLabels({ fundamentals }, { symbol: 'SPY.US' });
    assert.ok(labels.includes('us'));
    assert.ok(labels.includes('equity'));
    assert.ok(labels.includes('large-cap'));
    assert.ok(labels.includes('spdr'));
    assert.equal(labels.includes('short-duration'), false);
  });

  it('etfHasAllLabels requires every selected label', () => {
    assert.equal(
      etfHasAllLabels(['china', 'technology'], ['china', 'technology', 'equity']),
      true,
    );
    assert.equal(
      etfHasAllLabels(['china', 'technology'], ['china', 'equity']),
      false,
    );
  });

  it('etfHasNoneOfLabels rejects when any excluded label is present', () => {
    assert.equal(etfHasNoneOfLabels(['leveraged'], ['equity', 'us']), true);
    assert.equal(etfHasNoneOfLabels(['leveraged'], ['leveraged', 'equity']), false);
    assert.equal(etfHasNoneOfLabels(['leveraged'], ['inverse', 'equity']), false);
    assert.equal(etfHasNoneOfLabels(['leveraged'], []), true);
  });

  it('exposes label definitions by id', () => {
    const china = getEtfLabelById('china');
    assert.ok(china);
    assert.equal(china.parentLabelId, 'geography');
    assert.ok(china.columns.length > 0);
  });

  it('materializes ancestor labels on compute', () => {
    const fundamentals = {
      General: { Category: 'Large Blend' },
      ETF_Data: {
        Index_Name: 'S&P 500 Index',
        Company_Name: 'State Street Investment Management',
        Asset_Allocation: {
          'Stock US': { 'Net_Assets_%': '99.5' },
        },
        World_Regions: {
          'North America': { 'Equity_%': '99.6' },
        },
        Market_Capitalisation: {
          Mega: '47',
          Big: '34',
        },
      },
    };

    const labels = computeEtfLabels({ fundamentals }, { symbol: 'SPY.US' });
    assert.ok(labels.includes('geography'));
    assert.ok(labels.includes('asset-class'));
    assert.ok(labels.includes('cap-size'));
  });

  it('tags leveraged ETFs from name when category is missing', () => {
    const cases = [
      ['NETX.US', 'Tradr 2X Long NET Daily ETF'],
      ['TXXS.US', '21Shares 2x Long Sui ETF'],
      ['HBTPF.US', 'BetaPro Crude Oil Inverse Leveraged Daily Bear ETF'],
      ['SLON.US', 'ProShares Ultra Solana ETF'],
      ['SOLT.US', '2x Solana ETF'],
    ];

    for (const [symbol, name] of cases) {
      const labels = computeEtfLabels(
        { fundamentals: { General: { Name: name, Category: null } } },
        { symbol, name },
      );
      assert.ok(labels.includes('leveraged'), `${symbol} should be leveraged`);
    }
  });

  it('does not tag ultra-short bond ETFs as leveraged', () => {
    const labels = computeEtfLabels(
      {
        fundamentals: {
          General: {
            Name: 'abrdn Ultra Short Municipal Income Active ETF',
            Category: 'Ultrashort Bond',
          },
        },
      },
      { symbol: 'AMUN.US', name: 'abrdn Ultra Short Municipal Income Active ETF' },
    );
    assert.equal(labels.includes('leveraged'), false);
  });

  it('tags crypto ETFs from name and Digital Assets category', () => {
    const solana = computeEtfLabels(
      {
        fundamentals: {
          General: { Name: 'ProShares Ultra Solana ETF', Category: 'Digital Assets' },
        },
      },
      { symbol: 'SLON.US', name: 'ProShares Ultra Solana ETF' },
    );
    assert.ok(solana.includes('crypto'));

    const eth = computeEtfLabels(
      {
        fundamentals: {
          General: {
            Name: 'Volatility Shares Trust - 2x Ether ETF',
            Category: 'Digital Assets',
          },
        },
      },
      { symbol: 'ETHU.US', name: 'Volatility Shares Trust - 2x Ether ETF' },
    );
    assert.ok(eth.includes('crypto'));
    assert.ok(eth.includes('ethereum'));
  });

  it('does not tag Netherlands equity ETF as crypto', () => {
    const labels = computeEtfLabels(
      {
        fundamentals: {
          General: {
            Name: 'iShares MSCI Netherlands ETF',
            Category: 'Focused Region',
          },
        },
      },
      { symbol: 'EWN.US', name: 'iShares MSCI Netherlands ETF' },
    );
    assert.equal(labels.includes('crypto'), false);
    assert.equal(labels.includes('ethereum'), false);
  });

  it('etfHasNoneOfLabels excluding crypto also blocks bitcoin tag', () => {
    assert.equal(etfHasNoneOfLabels(['crypto'], ['bitcoin', 'us']), false);
    assert.equal(etfHasNoneOfLabels(['crypto'], ['equity', 'us']), true);
  });

  it('etfHasNoneOfLabels excluding bonds ignores stale short-duration on equity ETFs', () => {
    const fundamentals = {
      symbol: 'SPY.US',
      fundamentals: {
        General: { Category: 'Large Blend', Name: 'SPDR S&P 500 ETF Trust' },
        ETF_Data: {
          Asset_Allocation: { Bond: { 'Net_Assets_%': '0' } },
          Fixed_Income: {
            EffectiveDuration: { 'Fund_%': '0', Relative_to_Category: '6.6' },
          },
        },
      },
    };
    const catalog = { symbol: 'SPY.US', name: 'SPDR S&P 500 ETF Trust' };
    assert.equal(
      etfHasNoneOfLabels(['bonds'], ['equity', 'us', 'short-duration'], {
        fundamentalsDoc: fundamentals,
        catalogEntry: catalog,
      }),
      true,
    );
  });

  it('tags target-maturity bond ETFs as bonds', () => {
    const cases = [
      ['IBHF.US', 'iShares iBonds 2026 Term High Yield and Income ETF'],
      ['IBTG.US', 'iShares iBonds Dec 2026 Term Treasury ETF'],
      ['BSCQ.US', 'Invesco BulletShares 2026 Corporate Bond ETF'],
    ];

    for (const [symbol, name] of cases) {
      const labels = computeEtfLabels(
        {
          fundamentals: {
            General: { Category: 'Target Maturity', Name: name },
            ETF_Data: { Asset_Allocation: { Bond: { 'Net_Assets_%': '40' } } },
          },
        },
        { symbol, name },
      );
      assert.ok(labels.includes('bonds'), `${symbol} should be bonds`);
    }
  });

  it('etfHasNoneOfLabels excluding bonds blocks target-maturity bond funds without stored tag', () => {
    const fundamentals = {
      fundamentals: {
        General: {
          Category: 'Target Maturity',
          Name: 'iShares iBonds Dec 2026 Term Treasury ETF',
        },
        ETF_Data: { Asset_Allocation: { Bond: { 'Net_Assets_%': '40' } } },
      },
    };
    const catalog = {
      symbol: 'IBTG.US',
      name: 'iShares iBonds Dec 2026 Term Treasury ETF',
    };

    assert.equal(
      etfHasNoneOfLabels(['bonds'], ['dividend', 'ishares', 'us'], {
        fundamentalsDoc: fundamentals,
        catalogEntry: catalog,
      }),
      false,
    );
  });

  it('does not tag target-maturity bond ETFs as clean-energy from sustainability alone', () => {
    const labels = computeEtfLabels(
      {
        fundamentals: {
          General: {
            Category: 'Target Maturity',
            Name: 'Invesco BulletShares 2026 Corporate Bond ETF',
          },
          ETF_Data: {
            MorningStar: { Sustainability_Ratio: '4' },
            Asset_Allocation: { Bond: { 'Net_Assets_%': '40' } },
          },
        },
      },
      {
        symbol: 'BSCQ.US',
        name: 'Invesco BulletShares 2026 Corporate Bond ETF',
      },
    );
    assert.ok(labels.includes('bonds'));
    assert.equal(labels.includes('clean-energy'), false);
  });

  it('tags EIDO with indonesia (name/description) but not china', () => {
    const fundamentals = {
      General: {
        Name: 'iShares MSCI Indonesia ETF',
        Description:
          'The index is designed to measure the performance of the equity market in Indonesia.',
        Category: 'Focused Region',
      },
      ETF_Data: {
        Index_Name: null,
        Company_Name: 'BlackRock Fund Advisors',
        World_Regions: {
          'Asia Emerging': { 'Equity_%': '100' },
        },
      },
    };
    const catalog = {
      symbol: 'EIDO.US',
      name: 'iShares MSCI Indonesia ETF',
      listingExchange: 'US',
    };

    const labels = computeEtfLabels({ fundamentals }, catalog);
    assert.ok(labels.includes('indonesia'));
    assert.ok(labels.includes('msci-indonesia'));
    assert.ok(labels.includes('asean'));
    assert.equal(labels.includes('china'), false);
  });

  it('tags SOXX as semiconductors from its name, not as options-based from boilerplate', () => {
    const fundamentals = {
      General: {
        Name: 'iShares Semiconductor ETF',
        Category: 'Technology Equity',
        Description:
          'The fund generally will invest at least 80% of its assets in the component securities of its underlying index. The fund may invest up to 20% of its assets in certain futures, options and swap contracts, cash and cash equivalents.',
      },
      ETF_Data: { Index_Name: null, Company_Name: 'iShares' },
    };
    const labels = computeEtfLabels({ fundamentals }, { symbol: 'SOXX.US', name: 'iShares Semiconductor ETF' });
    assert.ok(labels.includes('semiconductors'));
    assert.equal(labels.includes('options-based'), false);
    assert.equal(labels.includes('strategy'), false);
  });

  it('still tags real options strategy ETFs', () => {
    const covered = computeEtfLabels(
      { fundamentals: { General: { Name: 'Global X Nasdaq 100 Covered Call ETF' }, ETF_Data: {} } },
      { symbol: 'QYLD.US', name: 'Global X Nasdaq 100 Covered Call ETF' },
    );
    assert.ok(covered.includes('options-based'));

    const sellsOptions = computeEtfLabels(
      {
        fundamentals: {
          General: {
            Name: 'Example Income ETF',
            Description: 'The fund sells call options on the S&P 500 Index each month.',
          },
          ETF_Data: {},
        },
      },
      { symbol: 'EXAM.US', name: 'Example Income ETF' },
    );
    assert.ok(sellsOptions.includes('options-based'));

    const swapsAndOptions = computeEtfLabels(
      {
        fundamentals: {
          General: {
            Name: 'Example Boost ETF',
            Description: 'The fund uses swaps and options on the underlying stock to seek weekly income.',
          },
          ETF_Data: {},
        },
      },
      { symbol: 'BOOST.US', name: 'Example Boost ETF' },
    );
    assert.ok(swapsAndOptions.includes('options-based'));
  });

  it('tags CLO ETFs by name without matching cloud computing funds', () => {
    const cloFundamentals = {
      General: {
        Name: 'Janus Henderson AAA CLO ETF',
        Description: 'Seeks income from investment-grade CLO tranches.',
        Category: 'Bank Loan',
      },
      ETF_Data: {
        Index_Name: 'Bloomberg AAA CLO Index',
        Asset_Allocation: { Bond: { 'Net_Assets_%': '95' } },
      },
    };
    const cloCatalog = {
      symbol: 'JAAA.US',
      name: 'Janus Henderson AAA CLO ETF',
      listingExchange: 'US',
    };

    const cloLabels = computeEtfLabels({ fundamentals: cloFundamentals }, cloCatalog);
    assert.ok(cloLabels.includes('clo'));
    assert.ok(cloLabels.includes('bonds'));

    const cloudFundamentals = {
      General: {
        Name: 'Global X Cloud Computing ETF',
        Description: 'Tracks cloud computing and SaaS companies.',
        Category: 'Technology',
      },
      ETF_Data: {
        Index_Name: 'Indxx Global Cloud Computing Index',
      },
    };
    const cloudCatalog = {
      symbol: 'CLOU.US',
      name: 'Global X Cloud Computing ETF',
      listingExchange: 'US',
    };

    const cloudLabels = computeEtfLabels({ fundamentals: cloudFundamentals }, cloudCatalog);
    assert.ok(cloudLabels.includes('cloud'));
    assert.equal(cloudLabels.includes('clo'), false);
  });

  it('tags production rare-earth and rare-metals ETFs from EODHD text fields', () => {
    const remxLabels = computeEtfLabels(
      {
        fundamentals: {
          General: {
            Name: 'VanEck Rare Earth/Strategic Metals ETF',
            Category: 'Miscellaneous Sector',
          },
          ETF_Data: {
            Index_Name: 'MVIS Global Rare Earth/Strategic Metals Index',
          },
        },
      },
      { symbol: 'REMX.US', name: 'VanEck Rare Earth/Strategic Metals ETF' },
    );
    assert.ok(remxLabels.includes('rare-earth'));
    assert.ok(remxLabels.includes('rare-metals'));

    const rexcLabels = computeEtfLabels(
      {
        fundamentals: {
          General: { Name: 'Sprott Rare Earths Ex-China ETF', Category: 'Miscellaneous Sector' },
          ETF_Data: { Index_Name: 'Nasdaq Sprott Rare Earths Ex-China Index' },
        },
      },
      { symbol: 'REXC.US', name: 'Sprott Rare Earths Ex-China ETF' },
    );
    assert.ok(rexcLabels.includes('rare-earth'));
    assert.equal(rexcLabels.includes('rare-metals'), false);

    const pickLabels = computeEtfLabels(
      {
        fundamentals: {
          General: { Name: 'iShares MSCI Global Metals & Mining ETF', Category: 'Natural Resources' },
          ETF_Data: { Index_Name: 'MSCI ACWI Select Metals & Mining Producers Index' },
        },
      },
      { symbol: 'PICK.US', name: 'iShares MSCI Global Metals & Mining ETF' },
    );
    assert.equal(pickLabels.includes('rare-earth'), false);
    assert.equal(pickLabels.includes('rare-metals'), false);
  });
});
