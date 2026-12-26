// Собирает компактные справочники для приложения из открытых данных Travelpayouts.
// Запуск: npm run data
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const BASE = 'https://api.travelpayouts.com/data/ru/';
const load = async (name) => {
  const res = await fetch(`${BASE}${name}.json`);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res.json();
};

const [cities, airports, countries, airlines] = await Promise.all(
  ['cities', 'airports', 'countries', 'airlines'].map(load),
);
const world = JSON.parse(
  await readFile(new URL('../node_modules/world-countries/countries.json', import.meta.url)),
);

const CIS = new Set(['RU', 'UA', 'BY', 'KZ', 'UZ', 'KG', 'TJ', 'TM', 'AM', 'AZ', 'GE', 'MD']);
const round = (n) => Math.round(n * 1000) / 1000;

const airportsByCity = new Map();
for (const a of airports) {
  if (a.iata_type !== 'airport' || !/^[A-Z]{3}$/.test(a.code)) continue;
  if (!airportsByCity.has(a.city_code)) airportsByCity.set(a.city_code, []);
  airportsByCity.get(a.city_code).push(a);
}

// [код, название, название en, страна, широта, долгота, вес, [коды аэропортов]]
const cityRows = cities
  .filter((c) => airportsByCity.has(c.code) && (c.has_flightable_airport || CIS.has(c.country_code)))
  .map((c) => {
    const own = airportsByCity.get(c.code);
    const active = own.filter((a) => a.flightable).length;
    const en = c.name_translations?.en ?? c.name;
    return [
      c.code, c.name, en === c.name ? '' : en, c.country_code,
      round(c.coordinates.lat), round(c.coordinates.lon), active,
      own.map((a) => a.code).filter((x) => x !== c.code),
    ];
  })
  .sort((a, b) => a[0].localeCompare(b[0]));

// Территории, которых нет в списке ISO: относим к континенту, но отдельной страной не считаем.
const EXTRA_CONTINENT = { KX: 'EU', AB: 'AS', NY: 'AS' };
const continentOf = (w, code) => {
  if (!w) return EXTRA_CONTINENT[code] ?? '';
  if (w.region === 'Americas') return w.subregion === 'South America' ? 'SA' : 'NA';
  return { Europe: 'EU', Asia: 'AS', Africa: 'AF', Oceania: 'OC', Antarctic: 'AN' }[w.region] ?? '';
};

// код -> [название, числовой ISO-код для карты, континент, 1 если входит в 195 стран]
const used = new Set([...cityRows.map((r) => r[3]), 'MC']); // Монако нужно городам для поездов
const worldByCode = new Map(world.map((w) => [w.cca2, w]));
const countryMap = {};
for (const c of countries) {
  if (!used.has(c.code)) continue;
  const w = worldByCode.get(c.code);
  const counted = w && (w.unMember || c.code === 'VA' || c.code === 'PS');
  countryMap[c.code] = [c.name, w?.ccn3 ?? '', continentOf(w, c.code), counted ? 1 : 0];
}
for (const code of used) if (!countryMap[code]) console.warn('нет страны', code);

const airlineRows = airlines
  .filter((a) => /^[A-Z0-9]{2}$/.test(a.code))
  .map((a) => [a.code, a.name ?? a.name_translations?.en ?? a.code])
  .sort((a, b) => a[0].localeCompare(b[0]));

await mkdir(new URL('../src/data/', import.meta.url), { recursive: true });
const save = (name, data) =>
  writeFile(new URL(`../src/data/${name}.json`, import.meta.url), JSON.stringify(data));
await save('places', { cities: cityRows, countries: countryMap });
await save('airlines', airlineRows);
console.log(`городов: ${cityRows.length}, стран: ${Object.keys(countryMap).length}, авиакомпаний: ${airlineRows.length}`);
for (const [k, v] of Object.entries(countryMap)) if (!v[2]) console.warn('нет континента', k, v);
