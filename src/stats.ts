import type { Country, Place, Trip } from './types.ts';

export const EARTH_KM = 40075;
export const MOON_KM = 384400;
export const WORLD_COUNTRIES = 195;
const RADIUS = 6371;

export interface Measure {
  km: (trip: Trip, a: Place, b: Place) => number;
  hours: (trip: Trip, km: number) => number;
}

type Point = Pick<Place, 'lat' | 'lon'>;

/** Расстояние по дуге большого круга, км. */
export function distance(a: Point, b: Point): number {
  const r = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 2 * RADIUS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Полёт: кратчайший путь, крейсерские 800 км/ч плюс полчаса на набор и снижение. */
export const planeMeasure: Measure = {
  km: (_, a, b) => distance(a, b),
  hours: (_, km) => km / 800 + 0.5,
};

const FAST = /сапсан|финист|shinkansen|синкансэн|tgv|\bice\b|\bave\b|frecciarossa|italo|eurostar|ktx|thsr|фусин|fuxing|crh/i;
/**
 * Поезд: рельсы в среднем на 20% длиннее прямой, скорость с остановками 65 км/ч или 160 км/ч у скоростных.
 * Введённые пользователем расстояние и время всегда важнее оценки.
 */
export const trainMeasure: Measure = {
  km: (t, a, b) => t.km ?? distance(a, b) * 1.2,
  hours: (t, km) => (t.minutes ? t.minutes / 60 : km / (FAST.test(t.train ?? '') ? 160 : 65)),
};

/** Россия разделена по Уралу, остальные страны целиком относятся к одному континенту. */
export function continentOf(place: Place, country?: Country): string {
  if (place.country === 'RU') return place.lon > 60 || place.lon < 0 ? 'AS' : 'EU';
  return country?.continent ?? '';
}

export interface Bucket { label: string; full: string; km: number; trips: number }
export interface Count { name: string; count: number }

export interface Stats {
  trips: number;
  km: number;
  hours: number;
  cities: string[];
  countries: string[];
  /** Сколько стран из списка 195. */
  countriesCounted: number;
  continents: string[];
  buckets: Bucket[];
}

export interface Dict { places: Map<string, Place>; countries: Map<string, Country>; measure: Measure }

const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];

export const tripKm = (f: Trip, dict: Dict): number => {
  const a = dict.places.get(f.from);
  const b = dict.places.get(f.to);
  return a && b ? dict.measure.km(f, a, b) : 0;
};

export const tally = (values: (string | undefined)[]): Count[] => {
  const map = new Map<string, number>();
  for (const v of values) if (v) map.set(v, (map.get(v) ?? 0) + 1);
  return [...map].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
};

/** Поездки с датой позже сегодняшней ещё не состоялись и в статистику не входят. */
export const isPlanned = (f: Trip, today: string) => f.date > today;

export const yearsOf = (trips: Trip[]) =>
  [...new Set(trips.map((f) => f.date.slice(0, 4)))].sort((a, b) => b.localeCompare(a));

/** year = null означает «за всё время»: график по годам, иначе по месяцам. */
export function computeStats(trips: Trip[], year: string | null, dict: Dict): Stats {
  const list = year ? trips.filter((f) => f.date.startsWith(year)) : trips;
  const buckets = new Map<string, Bucket>();
  if (year) {
    MONTHS.forEach((m, i) =>
      buckets.set(String(i + 1).padStart(2, '0'), { label: m[0].toUpperCase(), full: `${m} ${year}`, km: 0, trips: 0 }),
    );
  } else if (list.length) {
    const ys = list.map((f) => Number(f.date.slice(0, 4)));
    for (let y = Math.min(...ys); y <= Math.max(...ys); y++)
      buckets.set(String(y), { label: String(y), full: `${y} год`, km: 0, trips: 0 });
  }

  const cities = new Set<string>();
  const visited = new Set<string>();
  const continents = new Set<string>();
  let total = 0;
  let hours = 0;
  for (const f of list) {
    const d = tripKm(f, dict);
    total += d;
    hours += d ? dict.measure.hours(f, d) : 0;
    const bucket = buckets.get(year ? f.date.slice(5, 7) : f.date.slice(0, 4));
    if (bucket) {
      bucket.km += d;
      bucket.trips += 1;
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
    trips: list.length,
    km: total,
    hours,
    cities: [...cities],
    countries: [...visited],
    countriesCounted: [...visited].filter((c) => dict.countries.get(c)?.counted).length,
    continents: [...continents],
    buckets: [...buckets.values()],
  };
}

