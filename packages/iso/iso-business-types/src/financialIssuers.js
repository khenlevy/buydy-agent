import { STOCK_HEATMAP_EX_US_BANKS_INDUSTRIES } from './stockHeatmapViews/sectorIndustryLists.js';

/**
 * Valuation reason code: debt is a financial company's raw material, so a free-cash-flow DCF does
 * not describe it. The scanner stores it with N/A; the trading agent must not buy or sell on it.
 */
export const DCF_NOT_APPLICABLE_FINANCIAL = 'DCF_NOT_APPLICABLE_FINANCIAL';

/**
 * EODHD `General.Industry` strings (prod labels, 2026-12-17) of companies that fund themselves with
 * deposits, client money or premiums. Asset managers, exchanges, insurance brokers and shell
 * companies are left out: their debt is ordinary debt.
 */
export const DCF_EXCLUDED_FINANCIAL_INDUSTRIES = Object.freeze([
  ...STOCK_HEATMAP_EX_US_BANKS_INDUSTRIES,
  'Banks',
  'Banks-Regional',
  'Banks-Diversified',
  'Banking Services',
  'Capital Markets',
  'Investment Banking & Investment Services',
  'Credit Services',
  'Mortgage Finance',
  'Financial Conglomerates',
  'Diversified Financial Services',
  'Insurance',
  'Insurance - Diversified',
  'Insurance - Life',
  'Insurance - Property & Casualty',
  'Insurance - Reinsurance',
  'Insurance - Specialty',
]);

/**
 * Valuation reason codes: the value rests on something the source did not report, so it is stored
 * with LOW quality. The trading agent neither buys nor sells on it.
 */
export const DEBT_NOT_REPORTED = 'DEBT_NOT_REPORTED';
export const INDUSTRY_UNKNOWN = 'INDUSTRY_UNKNOWN';

/** Words that name a bank, broker, lender or insurer when EODHD sends no industry. */
const FINANCIAL_NAME =
  /\b(banks?|banco|banca|banque|bankasi|banken|bancorp|bankshares|insurance|reinsurance|assurance|assicurazioni|securities|financial|financiero)\b/i;

/** EODHD `General.Industry`, or null when it is empty (regional German lines, RMB counters). */
export function issuerIndustry(general) {
  return String(general?.Industry || '').trim() || null;
}

/**
 * True for banks, brokers, lenders, insurers and financial conglomerates. The company name decides
 * only when there is no industry.
 *
 * @param {{ Industry?: string|null, Name?: string|null }|null|undefined} general EODHD `General`
 */
export function isDcfExcludedFinancial(general) {
  const industry = issuerIndustry(general);
  return industry
    ? DCF_EXCLUDED_FINANCIAL_INDUSTRIES.includes(industry)
    : FINANCIAL_NAME.test(String(general?.Name || ''));
}
