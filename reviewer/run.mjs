import {readFile, rename, writeFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {compareApis, nextBatch, recordBatch, uniquePapers} from './core.mjs';
import {probeApis} from './probe-apis.mjs';

const local = name => new URL(name, import.meta.url);
const read = async path => JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
const {values} = parseArgs({options: {
  proposals: {type:'string'}, observation: {type:'string'}, ledger: {type:'string'},
  literature: {type:'string'}, date: {type:'string'}, monthly: {type:'boolean'},
  probe: {type:'boolean'}, recheck: {type:'boolean'}
}});
const queue = await read(local('queue.json'));
const baseline = await read(local('apis-baseline.json'));
const defaultLedger = !values.ledger;
const ledgerPath = values.ledger ?? local('ledger.json');
let ledger;
try {
  ledger = await read(ledgerPath);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  ledger = {schema_version:1, records:[]};
}
const reviewDate = values.date ?? new Intl.DateTimeFormat('en-CA', {
  timeZone:'America/Los_Angeles', year:'numeric', month:'2-digit', day:'2-digit'
}).format(new Date());
const proposals = values.proposals ? await read(values.proposals) : [];
if (values.proposals) {
  const next = recordBatch(queue, ledger, proposals, {recheck:values.recheck});
  const temp = defaultLedger ? local('ledger.json.tmp') : ledgerPath + '.tmp';
  if (JSON.stringify(next) !== JSON.stringify(ledger)) {
    await writeFile(temp, JSON.stringify(next, null, 2) + '\n');
    await rename(temp, ledgerPath);
  }
  ledger = next;
}
const observation = values.observation ? await read(values.observation) :
  values.probe ? await probeApis(baseline) : null;
const apis = compareApis(baseline, observation);
const report = {date:reviewDate, apis, reviewed:proposals, total:queue.length,
  dispositions:ledger.records.length,
  unresolved:ledger.records.filter(record => record.disposition !== 'verified link'),
  next:nextBatch(queue, ledger)};
if (values.monthly || (/^\d{4}-\d{2}-0[1-7]$/.test(reviewDate) && new Date(reviewDate + 'T12:00:00Z').getUTCDay() === 5)) {
  const seed = await read(local('literature-seed.json'));
  const discovered = values.literature ? await read(values.literature) : [];
  report.literature = {status:values.literature ? 'searched' : 'seed only',
    candidates:uniquePapers([...seed, ...discovered])};
}
console.log(JSON.stringify(report, null, 2));
