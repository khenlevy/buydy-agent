// Readers for a deep-dive company: sector, industry, name, country, and the stored DCF.

export function readSector(detail) {
  return detail?.company?.sector || detail?.listing?.sector || null;
}

export function readIndustry(detail) {
  return detail?.company?.industry || detail?.industry || detail?.listing?.industry || null;
}

export function readName(detail) {
  return detail?.company?.name || detail?.name || detail?.company?.companyName || null;
}

export function readCountry(detail) {
  return detail?.listing?.country || detail?.company?.country || null;
}

export function readDcf(detail) {
  const dcf = detail?.models?.dcf || detail?.metrics?.valuationDCF || null;
  return {
    quality: dcf?.quality ?? null,
    upsidePct: dcf?.upsidePct ?? null,
  };
}
