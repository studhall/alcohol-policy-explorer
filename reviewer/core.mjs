export const keyOf = row => [row.fips, row.topic, row.effective_date].join('|');
const dispositions = new Set(['verified link', 'needs source', 'conflicting evidence']);
export const batchLimit = 5;

export function nextBatch(queue, ledger) {
  const reviewed = new Set(ledger.records.map(keyOf));
  return queue.filter(row => !reviewed.has(keyOf(row))).slice(0, batchLimit);
}

export function recordBatch(queue, ledger, proposals, {recheck = false} = {}) {
  if (proposals.length > batchLimit) throw new Error('Review at most five records per run.');
  const queued = new Map(queue.map(row => [keyOf(row), row]));
  const reviewed = new Map(ledger.records.map(row => [keyOf(row), row]));
  const eligible = new Set(nextBatch(queue, ledger).map(keyOf));
  const seen = new Set();
  for (const proposal of proposals) {
    const key = keyOf(proposal);
    if (!queued.has(key) || seen.has(key) || !dispositions.has(proposal.disposition)) {
      throw new Error('Invalid proposal key or disposition: ' + key);
    }
    seen.add(key);
    const prior = reviewed.get(key);
    const record = {...queued.get(key), ...proposal, approval: prior?.approval ?? 'pending'};
    if (reviewed.has(key)) {
      if (JSON.stringify(prior) === JSON.stringify(record)) continue;
      if (!recheck || prior.disposition === 'verified link' || prior.approval !== 'pending') {
        throw new Error('Already reviewed; revise through the review ledger: ' + key);
      }
    }
    if (!prior && !eligible.has(key)) throw new Error('Record is outside the current batch: ' + key);
    if (!proposal.reason || !proposal.sources?.length || proposal.sources.some(source => !source.url?.startsWith('https://'))) {
      throw new Error('Each disposition needs a reason and source links: ' + key);
    }
    if (proposal.disposition === 'verified link' && (!proposal.instrument_id || !proposal.provision)) {
      throw new Error('Verified links need the instrument identifier and provision: ' + key);
    }
    reviewed.set(key, record);
  }
  return {schema_version:1, records:[...reviewed.values()]};
}

export function compareApis(baseline, observed) {
  if (!observed) return {status:'source unavailable', detail:'No current APIS observation.'};
  const missing = ['topics','windows','queryCounts'].filter(name =>
    !observed[name] || !Object.keys(observed[name]).length);
  const changed = [];
  const topicLabel = value => value?.replace(/<U\+201[CD]>|[“”]/g, '"')
    .replace(/\s*\((?:Alcohol|Drugs)\)$/, '').trim();
  for (const check of ['topics','windows','queryCounts'].filter(name => !missing.includes(name))) {
    const before = baseline[check];
    const after = observed[check];
    for (const label of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const equal = check === 'topics' ? topicLabel(before[label]) === topicLabel(after[label]) :
        before[label] === after[label];
      if (!equal) changed.push({check,label,before:before[label],after:after[label]});
    }
  }
  return {status:changed.length ? 'possible update' : missing.length ? 'source unavailable' : 'unchanged',
    checked_at:observed.checked_at, missing, changed, detail:observed.detail};
}

export function uniquePapers(rows) {
  const seen = new Set();
  return rows.filter(row => {
    const doi = row.doi?.trim().toLowerCase().replace(/^https?:\/\/doi\.org\//, '');
    const pmid = row.pmid?.trim();
    const ids = [doi && 'doi:' + doi, pmid && 'pmid:' + pmid].filter(Boolean);
    const duplicate = ids.some(id => seen.has(id));
    ids.forEach(id => seen.add(id));
    return ids.length && !duplicate;
  });
}

export function libraryMatch(metadata, approval) {
  if (!metadata?.data || metadata.data.itemType === 'attachment' || metadata.data.itemType === 'note' ||
      !metadata.data.title?.trim()) return null;
  const {title, date, DOI, creators} = metadata.data;
  const target = new URL('https://www.zotero.org/groups/6797503/items/' + approval.key);
  const doi = DOI?.trim().replace(/^https?:\/\/doi\.org\//i, '') ?? '';
  return {key:approval.key, title, year:date?.match(/\b\d{4}\b/)?.[0] ?? '',
    authors:(creators ?? []).filter(item => item.creatorType === 'author')
      .map(item => item.name || [item.firstName,item.lastName].filter(Boolean).join(' ')),
    url:/^10\.\d+\//.test(doi) ? 'https://doi.org/' + encodeURI(doi) : target.href,
    topics:approval.topics ?? [], laws:approval.laws ?? []};
}
