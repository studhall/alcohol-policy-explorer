import {readFile, writeFile} from 'node:fs/promises';
import {keyOf} from './core.mjs';

const dir = new URL('.', import.meta.url);
const ledger = JSON.parse(await readFile(new URL('ledger.json', dir), 'utf8'));
const approved = JSON.parse(await readFile(new URL('approved-laws.json', dir), 'utf8'));
const keys = new Map(ledger.records.map(row => [keyOf(row), row]));
const published = new Set();
const instruments = new Set();
const output = process.argv[2];
if (!output) throw new Error('Usage: node reviewer/build-law-links.mjs path/to/legislation.mjs');
const legislation = approved.map(({keys:approvedKeys, ...instrument}) => {
  if (instruments.has(instrument.id)) throw new Error('Repeated instrument ID: ' + instrument.id);
  instruments.add(instrument.id);
  const links = approvedKeys.map(({key, url, citation}) => {
    const row = keys.get(key);
    if (!row || row.disposition !== 'verified link' || row.instrument_id !== instrument.id ||
        row.fips !== instrument.fips || published.has(key) || !row.sources.some(source => source.url === url)) {
      throw new Error('Invalid approval for APIS record ' + key);
    }
    published.add(key);
    return {topic:row.topic, effective_date:row.effective_date, citation, url};
  });
  return {...instrument, links};
});
await writeFile(output, 'export const legislation = ' + JSON.stringify(legislation, null, 2) + ';\n');
