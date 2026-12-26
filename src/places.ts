import raw from './data/places.json';
import airlinesRaw from './data/airlines.json';
import trainPlacesUrl from './data/train-places.json?url';
import type { Country, Place } from './types.ts';
import { normalize } from './format.ts';

type CityRow = [string, string, string, string, number, number, number, string[]];

export const countries = new Map<string, Country>(
  Object.entries(raw.countries as unknown as Record<string, [string, string, string, number]>).map(
    ([code, [name, isoNum, continent, counted]]) => [
      code,
      { name, isoNum, continent, counted: counted === 1 },
    ],
  ),
);

export interface Directory {
  places: Map<string, Place>;
  search: (query: string, limit?: number) => Place[];
}

/** Разговорные названия и сокращения. */
const ALIASES: Record<string, string> = {
  питер: 'санкт-петербург', спб: 'санкт-петербург', ленинград: 'санкт-петербург', мск: 'москва',
  екб: 'екатеринбург', нск: 'новосибирск', нн: 'нижний новгород', нижний: 'нижний новгород',
  владик: 'владивосток', минводы: 'минеральные воды', калик: 'калининград', ростов: 'ростов-на-дону',
};

/** Поиск по русскому и английскому названию, IATA-коду города или аэропорта и по стране. */
function createDirectory(list: Place[]): Directory {
  const index = list.map((place) => ({
    place,
    ru: normalize(place.name),
    en: normalize(place.nameEn),
    country: normalize(countries.get(place.country)?.name ?? ''),
    codes: [place.code, ...place.airports].map((c) => c.toLowerCase()),
  }));
  const search = (query: string, limit = 7) => {
    const q = normalize(query);
    if (!q) return [];
    const alias = ALIASES[q];
    const found: { place: Place; score: number }[] = [];
    for (const item of index) {
      let score = 0;
      if (alias && item.ru === alias) score = 120;
      else if (item.ru === q || item.en === q) score = 100;
      else if (q.length === 3 && item.codes.includes(q)) score = 90;
      else if (item.ru.startsWith(q) || item.en.startsWith(q)) score = 60;
      else if (item.ru.includes(` ${q}`) || item.en.includes(` ${q}`) || item.ru.includes(`-${q}`)) score = 40;
      else if (q.length > 2 && item.country.startsWith(q)) score = 20;
      if (score) found.push({ place: item.place, score: score + Math.min(item.place.weight, 6) * 2 });
    }
    return found
      .sort((a, b) => b.score - a.score || a.place.name.length - b.place.name.length)
      .slice(0, limit)
      .map((f) => f.place);
  };
  return { places: new Map(list.map((p) => [p.code, p])), search };
}

export const planeDirectory = createDirectory(
  (raw.cities as unknown as CityRow[]).map(([code, name, en, country, lat, lon, weight, airports]) => ({
    code, name, nameEn: en || name, country, lat, lon, weight, airports,
  })),
);

type TrainRow = [string, string, string, string, number, number, number, string];
let trainDirectory: Promise<Directory> | null = null;
/** Города для поездов загружаются отдельно, чтобы не замедлять запуск. */
export function loadTrainDirectory(): Promise<Directory> {
  trainDirectory ??= fetch(trainPlacesUrl)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<TrainRow[]>;
    })
    .then((rows) =>
      createDirectory(
        rows.map(([code, name, en, country, lat, lon, weight, region]) => ({
          code, name, nameEn: en || name, country, lat, lon, weight, airports: [], region: region || undefined,
        })),
      ),
    )
    .catch((error) => {
      trainDirectory = null;
      throw error;
    });
  return trainDirectory;
}

const airlines = (airlinesRaw as [string, string][]).map(([code, name]) => ({
  code,
  name,
  key: normalize(name),
}));

export function searchAirlines(query: string, limit = 5) {
  const q = normalize(query);
  if (!q) return [];
  return airlines
    .map((a) => ({
      a,
      score: a.code.toLowerCase() === q ? 3 : a.key.startsWith(q) ? 2 : a.key.includes(q) ? 1 : 0,
    }))
    .filter((x) => x.score)
    .sort((x, y) => y.score - x.score || x.a.name.length - y.a.name.length)
    .slice(0, limit)
    .map((x) => x.a);
}

export const airlineByCode = (code: string) => airlines.find((a) => a.code === code.toUpperCase());
