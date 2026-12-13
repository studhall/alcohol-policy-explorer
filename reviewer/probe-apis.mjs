const base = 'https://alcoholpolicy.niaaa.nih.gov';
const downloads = '/policy-topics/download-policy-topic-data';
const coverage = '/ajax/topic-data-download/output-coverage-dates/nojs';
const changes = '/policy-changes-at-a-glance';
const entities = {amp:'&', quot:'"', apos:"'", nbsp:' ', ndash:'–', mdash:'—', ldquo:'"', rdquo:'"'};

function clean(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (original, code) => {
    if (!code.startsWith('#')) return entities[code] ?? original;
    const hexadecimal = code.startsWith('#x');
    const value = Number.parseInt(code.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
    return value <= 0x10FFFF ? String.fromCodePoint(value) : original;
  }).replace(/\s+/g, ' ').trim();
}

export function readTopics(html) {
  const field = html.match(/<select\b[^>]*\bid="edit-topics-fieldset-1-topic"[^>]*>([\s\S]*?)<\/select>/i);
  if (!field) throw new Error('Topic selector unavailable');
  const topics = Object.fromEntries([...field[1].matchAll(/<option\b[^>]*\bvalue="cet__\w+\|\|([a-z0-9_]+)\|\|\d+"[^>]*>([\s\S]*?)<\/option>/gi)]
    .map(([,id,label]) => [id,clean(label)]));
  if (!Object.keys(topics).length) throw new Error('Topic selector empty');
  return topics;
}

function rows(html) {
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(([,row]) =>
    [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(([,cell]) => clean(cell)));
}

function matchTopic(value = '', topics) {
  const label = value.toLowerCase().replace(/[^a-z0-9]/g, '');
  const matches = Object.entries(topics).filter(([,name]) => {
    const normalized = name.toLowerCase().replace(/[^a-z0-9]/g, '');
    return normalized === label || normalized === label + 'alcohol' || normalized === label + 'drugs';
  });
  return matches.length === 1 ? matches[0][0] : null;
}

function date(value) {
  if (!/\d{4}/.test(value)) return null;
  const stamp = Date.parse(value + ' UTC');
  return Number.isNaN(stamp) ? null : new Date(stamp).toISOString().slice(0,10);
}

export async function probeApis(baseline, request = fetch) {
  async function get(path) {
    const response = await request(base + path, {signal:AbortSignal.timeout(14000)});
    if (!response.ok) throw new Error(path + ' HTTP ' + response.status);
    return response.text();
  }
  const [form, dates, query] = await Promise.allSettled([get(downloads),get(coverage),get(changes)]);
  const observed = {checked_at:new Date().toISOString(), detail:[]};
  try {
    if (form.status === 'rejected') throw form.reason;
    observed.topics = readTopics(form.value);
  } catch (error) {
    observed.detail.push(error.message);
  }
  const labels = observed.topics ?? baseline.topics;
  try {
    if (dates.status === 'rejected') throw dates.reason;
    const windows = Object.fromEntries(rows(dates.value).flatMap(([label,from,to]) => {
      const id = matchTopic(label, labels);
      const start = from && date(from);
      const end = to && date(to);
      return id && start && end ? [[id,start + '/' + end]] : [];
    }));
    if (Object.keys(windows).length !== Object.keys(labels).length) throw new Error('Coverage table could not be fully read. Use the APIS coverage dialog.');
    observed.windows = windows;
  } catch (error) {
    observed.detail.push(error.message);
  }
  try {
    if (query.status === 'rejected') throw query.reason;
    const report = query.value;
    const counts = Object.fromEntries(rows(report).flatMap(([label, ...cells]) => {
      const id = matchTopic(label, labels);
      const total = cells.at(-1)?.replaceAll(',','');
      return id && /^\d+$/.test(total) ? [[id,Number(total)]] : [];
    }));
    if (!Object.keys(baseline.queryCounts).every(id => Object.hasOwn(counts, id))) {
      throw new Error('Counts could not be fully read. Open the change-count report in APIS.');
    }
    observed.queryCounts = counts;
  } catch (error) {
    observed.detail.push(error.message);
  }
  return observed;
}
