/** Format one "id: raw | sector% | industry% | verdict" dossier line. */

function cell(value) {
  if (value == null) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

export function dossierLine(id, raw, sectorPct, industryPct, verdict) {
  return `${id}: ${cell(raw)} | ${cell(sectorPct)} | ${cell(industryPct)} | ${verdict}`;
}

/** Line for a reading with no cohort percentile. */
export function plainDossierLine(id, raw, verdict) {
  return dossierLine(id, raw, null, null, verdict);
}
