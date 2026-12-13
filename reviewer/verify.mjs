import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compareApis, keyOf, nextBatch, recordBatch, uniquePapers} from './core.mjs';
import {sync} from './sync-zotero.mjs';

const load = async name => JSON.parse((await readFile(new URL(name, import.meta.url), 'utf8')).replace(/^\uFEFF/, ''));
const queue = await load('queue.json');
const ledger = await load('ledger.json');
const baseline = await load('apis-baseline.json');
assert.equal(queue.length, 22);
assert.equal(new Set(ledger.records.map(keyOf)).size, 22);
assert.deepEqual(nextBatch(queue, ledger), []);
let replay = {schema_version:1, records:[]};
for (let index = 1; index <= 5; index++) {
  const batch = await load('manual/0' + index + '.json');
  replay = recordBatch(queue, replay, batch);
  assert.deepEqual(recordBatch(queue, replay, batch), replay);
}
assert.deepEqual(replay, ledger);
const byKey = new Map(ledger.records.map(row => [keyOf(row), row]));
assert.equal(byKey.get('53|abt_beer|2011-12-08').disposition, 'conflicting evidence');
assert.equal(byKey.get('53|acs_retail_dist_spirits|2011-12-08').disposition, 'verified link');
assert.equal(byKey.get('41|pac_priority_treat|2013-08-09').disposition, 'needs source');
assert.throws(() => recordBatch(queue, {records:[]}, [{...ledger.records[0], reason:''}]), /reason and source/);
assert.equal(compareApis(baseline, baseline).status, 'unchanged');
assert.equal(compareApis(baseline, {topics:baseline.topics}).status, 'source unavailable');
assert.equal(compareApis(baseline, null).status, 'source unavailable');
const revised = structuredClone(baseline);
revised.queryCounts.abt_beer++;
assert.equal(compareApis(baseline, revised).status, 'possible update');
const seeds = await load('literature-seed.json');
assert.equal(uniquePapers([...seeds, {doi:'https://doi.org/' + seeds[0].doi}, {pmid:seeds[1].pmid}]).length, 2);
const temporary = await mkdtemp(join(tmpdir(), 'apis-zotero-'));
try {
  const cache = join(temporary, 'research.json');
  const allowed = [{key:'ABCDEFG1', topics:['abt_beer'], laws:[]}];
  const successful = url => new Response(JSON.stringify(url.includes('/items/') ?
    {key:allowed[0].key,data:{itemType:'journalArticle',title:'A study',creators:[],date:'2026'}} : {}));
  assert.deepEqual(await sync([], cache, successful), {status:'synced', items:0});
  assert.deepEqual(await sync(allowed, cache, successful), {status:'synced', items:1});
  const lastSuccess = await readFile(cache, 'utf8');
  assert.equal((await sync(allowed, cache, () => new Response('', {status:503}))).status, 'source unavailable');
  assert.equal(await readFile(cache, 'utf8'), lastSuccess);
  assert.deepEqual(await sync(allowed, cache, url =>
    url.includes('/items/') ? new Response('', {status:404}) : successful(url)), {status:'synced', items:0});
} finally {
  await rm(join(temporary, 'research.json'), {force:true});
  await rmdir(temporary);
}
console.log('Passed 22 pilot dispositions, repeat batches, same-date and missing-source cases, APIS outages and changes, DOI/PMID deduplication, and Zotero empty, approval, removal and outage cases.');
