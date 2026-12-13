import {readFile, rename, writeFile} from 'node:fs/promises';
import {libraryMatch} from './core.mjs';

const base = 'https://api.zotero.org/groups/6797503';

export async function sync(approved, output, request = fetch) {
  const keys = new Set(approved.map(entry => entry.key));
  if (keys.size !== approved.length || [...keys].some(key => !/^[A-Z0-9]{8}$/.test(key))) {
    throw new Error('Use unique eight-character Zotero item keys.');
  }
  let items;
  try {
    const get = (path) => request(base + path, {signal:AbortSignal.timeout(15000)});
    const group = await get('?v=3');
    if (!group.ok) throw new Error('Zotero group HTTP ' + group.status);
    const found = await Promise.all(approved.map(async entry => {
      const response = await get('/items/' + entry.key + '?v=3');
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('Zotero item HTTP ' + response.status);
      const metadata = await response.json();
      if (metadata.key !== entry.key || metadata.data?.parentItem || metadata.data?.deleted) return null;
      return libraryMatch(metadata, entry);
    }));
    items = found.filter(Boolean);
  } catch (error) {
    return {status:'source unavailable', detail:error.message};
  }
  const temp = output + '.tmp';
  const serialized = JSON.stringify({items}, null, 2) + '\n';
  if (await readFile(output, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return '';
  }) !== serialized) {
    await writeFile(temp, serialized);
    await rename(temp, output);
  }
  return {status:'synced', items:items.length};
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/sync-zotero.mjs')) {
  const output = process.argv[2];
  if (!output) throw new Error('Usage: node reviewer/sync-zotero.mjs path/to/research.json');
  const approved = JSON.parse(await readFile(new URL('approved-zotero.json', import.meta.url), 'utf8'));
  console.log(JSON.stringify(await sync(approved, output)));
}
