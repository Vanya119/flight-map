// Собирает города для поездов из GeoNames (CC BY 4.0). Запуск: npm run data:trains
import { execFileSync } from 'node:child_process';
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = 'https://download.geonames.org/export/dump/';
// Минимальное население: для СНГ подробнее, для Европы и остального мира только крупнее.
const CIS = 'RU BY UA KZ UZ KG TJ TM AM AZ GE MD'.split(' ');
const EUROPE = 'AL AD AT BA BE BG CH CZ DE DK EE ES FI FR GB GR HR HU IE IT LI LT LU LV MC ME MK NL NO PL PT RO RS SE SI SK XK VA'.split(' ');
const WORLD = 'CN JP KR KP MN TW HK IN PK BD LK TH VN MY SG ID PH MM KH LA TR IR IQ IL SA AE EG MA TN DZ ZA KE TZ ET NG US CA MX AR CL BR PE BO AU NZ'.split(' ');
const minPopulation = (cc) => (CIS.includes(cc) ? 5000 : EUROPE.includes(cc) ? 25000 : 100000);
const COUNTRIES = [...CIS, ...EUROPE, ...WORLD];

// Архивы кешируются, поэтому прерванный запуск можно просто повторить.
const dir = process.env.GEONAMES_CACHE ?? join(tmpdir(), 'geonames-cache');
await mkdir(dir, { recursive: true });
const download = async (path) => {
  const file = join(dir, path.replaceAll('/', '_'));
  if (await access(file).then(() => true, () => false)) return file;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(BASE + path, { signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await writeFile(`${file}.part`, Buffer.from(await res.arrayBuffer()));
      await rename(`${file}.part`, file);
      return file;
    } catch (error) {
      if (attempt === 5) throw new Error(`${path}: ${error.message}`);
      await new Promise((r) => setTimeout(r, attempt * 1000));
    }
  }
};
const text = async (path) => {
  const file = await download(path);
  if (!path.endsWith('.zip')) return readFile(file, 'utf8');
  return execFileSync('unzip', ['-p', file, path.split('/').pop().replace('.zip', '.txt')], { maxBuffer: 2 ** 30 }).toString();
};
const rows = (s) => s.split('\n').filter(Boolean).map((l) => l.split('\t'));

const [cityText, adminText] = await Promise.all([text('cities5000.zip'), text('admin1CodesASCII.txt')]);
const cities = rows(cityText).filter(
  (r) => COUNTRIES.includes(r[8]) && Number(r[14]) >= minPopulation(r[8]) && !['PPLX', 'PPLH', 'PPLQ', 'PPLW', 'PPLCH'].includes(r[7]),
);
const admins = new Map(rows(adminText).map((r) => [r[0], { id: r[3], name: r[1] }]));

// Русские названия: приоритет у помеченных как основные.
const wanted = new Set([...cities.map((r) => r[0]), ...[...admins.values()].map((a) => a.id)]);
const russian = new Map();
const queue = [...COUNTRIES];
await Promise.all(Array.from({ length: 5 }, async () => {
  for (let cc = queue.shift(); cc; cc = queue.shift()) {
    for (const [, id, lang, name, preferred, , colloquial, historic] of rows(await text(`alternatenames/${cc}.zip`))) {
      if (lang !== 'ru' || !wanted.has(id) || colloquial === '1' || historic === '1' || !/[а-яё]/i.test(name)) continue;
      const known = russian.get(id);
      if (!known || (preferred === '1' && !known.preferred)) russian.set(id, { name, preferred: preferred === '1' });
    }
  }
}));

// Российские города, у которых в GeoNames нет русского названия.
const MISSING = {
  Murmansk: 'Мурманск', Petrodvorets: 'Петродворец', "Roshal’": 'Рошаль', Murmashi: 'Мурмаши', Malka: 'Малка',
  Kumylzhenskaya: 'Кумылженская', Vorotynsk: 'Воротынск', 'Verkh-Neyvinskiy': 'Верх-Нейвинский', 'Chistyye Bory': 'Чистые Боры',
  Pervomayskoye: 'Первомайское', Obruchevo: 'Обручево', Kisilevsk: 'Киселёвск', 'gorod Solnetchnogorsk': 'Солнечногорск',
  'Narian-Mar': 'Нарьян-Мар',
};
const nameOf = (r) => russian.get(r[0])?.name || (r[8] === 'RU' && MISSING[r[1]]) || r[1];
const count = new Map();
for (const r of cities) {
  const key = r[8] + nameOf(r);
  count.set(key, (count.get(key) ?? 0) + 1);
}
const round = (n) => Math.round(Number(n) * 1000) / 1000;
// [id, название, название en, страна, широта, долгота, вес по населению, регион для тёзок]
const out = cities.map((r) => {
  const name = nameOf(r);
  const admin = admins.get(`${r[8]}.${r[10]}`);
  const region = count.get(r[8] + name) > 1 && admin ? (russian.get(admin.id)?.name ?? admin.name).replace(' Область', ' область').replace(' Край', ' край') : '';
  // Крым и Абхазия в справочнике авиагородов выделены отдельными территориями, здесь так же.
  const country = { 'UA.11': 'KX', 'UA.20': 'KX', 'GE.02': 'AB' }[`${r[8]}.${r[10]}`] ?? r[8];
  const weight = Math.round(Math.max(0, Math.log10(Number(r[14])) - 3.7) * 18) / 10;
  return [r[0], name, r[2] === name ? '' : r[2], country, round(r[4]), round(r[5]), weight, region];
}).sort((a, b) => Number(a[0]) - Number(b[0]));
await writeFile(new URL('../src/data/train-places.json', import.meta.url), JSON.stringify(out));
const latin = out.filter((r) => !/[а-яё]/i.test(r[1])).length;
console.log(`городов: ${out.length}, без русского названия: ${latin}`);

const known = JSON.parse(await readFile(new URL('../src/data/places.json', import.meta.url))).countries;
console.log('нет в справочнике стран:', [...new Set(out.map((r) => r[3]))].filter((c) => !known[c]).join(' ') || 'все есть');
