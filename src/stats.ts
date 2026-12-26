import type { Country, Flight, Place } from './types.ts';

export const EARTH_KM = 40075;
export const MOON_KM = 384400;
export const WORLD_COUNTRIES = 195;
const RADIUS = 6371;

type Point = Pick<Place, 'lat' | 'lon'>;

/** Расстояние по дуге большого круга, км. */
export function distance(a: Point, b: Point): number {
  const r = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 2 * RADIUS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Оценка времени в воздухе: крейсерские 800 км/ч плюс полчаса на набор и снижение. */
export const airtime = (km: number) => km / 800 + 0.5;

/** Россия разделена по Уралу, остальные страны целиком относятся к одному континенту. */
export function continentOf(place: Place, country?: Country): string {
  if (place.country === 'RU') return place.lon > 60 || place.lon < 0 ? 'AS' : 'EU';
  return country?.continent ?? '';
}

export interface Bucket { label: string; full: string; km: number; flights: number }
export interface Count { name: string; count: number }

export interface Stats {
  flights: number;
  km: number;
  hours: number;
  cities: string[];
  countries: string[];
  /** Сколько стран из списка 195. */
  countriesCounted: number;
  continents: string[];
  buckets: Bucket[];
  airlines: Count[];
  aircraft: Count[];
  cabins: Count[];
}

export interface Dict { places: Map<string, Place>; countries: Map<string, Country> }

const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];

export const flightKm = (f: Flight, dict: Dict): number => {
  const a = dict.places.get(f.from);
  const b = dict.places.get(f.to);
  return a && b ? distance(a, b) : 0;
};

const tally = (values: (string | undefined)[]): Count[] => {
  const map = new Map<string, number>();
  for (const v of values) if (v) map.set(v, (map.get(v) ?? 0) + 1);
  return [...map].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
};

/** Полёты с датой позже сегодняшней ещё не состоялись и в статистику не входят. */
export const isPlanned = (f: Flight, today: string) => f.date > today;

export const yearsOf = (flights: Flight[]) =>
  [...new Set(flights.map((f) => f.date.slice(0, 4)))].sort((a, b) => b.localeCompare(a));

/** year = null означает «за всё время»: график по годам, иначе по месяцам. */
export function computeStats(flights: Flight[], year: string | null, dict: Dict): Stats {
  const list = year ? flights.filter((f) => f.date.startsWith(year)) : flights;
  const buckets = new Map<string, Bucket>();
  if (year) {
    MONTHS.forEach((m, i) =>
      buckets.set(String(i + 1).padStart(2, '0'), { label: m[0].toUpperCase(), full: `${m} ${year}`, km: 0, flights: 0 }),
    );
  } else if (list.length) {
    const ys = list.map((f) => Number(f.date.slice(0, 4)));
    for (let y = Math.min(...ys); y <= Math.max(...ys); y++)
      buckets.set(String(y), { label: String(y), full: `${y} год`, km: 0, flights: 0 });
  }

  const cities = new Set<string>();
  const visited = new Set<string>();
  const continents = new Set<string>();
  let total = 0;
  let hours = 0;
  for (const f of list) {
    const d = flightKm(f, dict);
    total += d;
    hours += airtime(d);
    const bucket = buckets.get(year ? f.date.slice(5, 7) : f.date.slice(0, 4));
    if (bucket) {
      bucket.km += d;
      bucket.flights += 1;
    }
    for (const code of [f.from, f.to]) {
      const place = dict.places.get(code);
      if (!place) continue;
      cities.add(code);
      visited.add(place.country);
      const c = continentOf(place, dict.countries.get(place.country));
      if (c) continents.add(c);
    }
  }
  return {
    flights: list.length,
    km: total,
    hours,
    cities: [...cities],
    countries: [...visited],
    countriesCounted: [...visited].filter((c) => dict.countries.get(c)?.counted).length,
    continents: [...continents],
    buckets: [...buckets.values()],
    airlines: tally(list.map((f) => f.airline)),
    aircraft: tally(list.map((f) => f.aircraft)),
    cabins: tally(list.map((f) => f.cabin)),
  };
}

export interface Achievement { icon: string; title: string; hint: string; value: number; goal: number }

export function achievements(s: Stats, longest: number): Achievement[] {
  const a = (icon: string, title: string, hint: string, value: number, goal: number) => ({ icon, title, hint, value, goal });
  return [
    a('🛫', 'Первый взлёт', '1 полёт', s.flights, 1),
    a('🎒', 'Лёгок на подъём', '10 полётов', s.flights, 10),
    a('🧳', 'Живу в аэропорту', '50 полётов', s.flights, 50),
    a('🦅', 'Дальний перелёт', 'Полёт от 5 000 км', longest, 5000),
    a('🏙', 'Горожанин мира', '10 городов', s.cities.length, 10),
    a('🗺', 'Пять флагов', '5 стран', s.countriesCounted, 5),
    a('🌐', 'Десять флагов', '10 стран', s.countriesCounted, 10),
    a('🧭', 'Три континента', '3 континента', s.continents.length, 3),
    a('🌍', 'Кругосветка', `${EARTH_KM.toLocaleString('ru-RU')} км`, s.km, EARTH_KM),
    a('🚀', 'Сто тысяч', `${(100000).toLocaleString('ru-RU')} км`, s.km, 100000),
    a('🌙', 'До Луны', `${MOON_KM.toLocaleString('ru-RU')} км`, s.km, MOON_KM),
    a('⏱', 'Неделя в небе', '168 часов', s.hours, 168),
  ];
}
