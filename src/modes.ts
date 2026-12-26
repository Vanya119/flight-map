import type { ModeId, Trip } from './types.ts';
import { EARTH_KM, MOON_KM, planeMeasure, trainMeasure, type Measure, type Stats } from './stats.ts';
import { duration, num, plural } from './format.ts';

export interface Achievement { icon: string; title: string; hint: string; value: number; goal: number }
export interface Comparison { icon: string; html: string; part: number }

export interface Mode {
  id: ModeId;
  measure: Measure;
  /** Цвет линий маршрута, «r,g,b». */
  color: string;
  /** Насколько можно приблизить планету, чтобы показать все маршруты сразу. */
  maxZoom: number;
  texts: {
    start: string; map: string; list: string; add: string; edit: string; fresh: string; remove: string; removeAsk: string;
    removed: string; emptyMap: string; emptyList: string; emptyStats: string; futureOnly: string; note: string; onWay: string;
  };
  count: (n: number) => string;
  /** Варианты поля cabin: ключ в хранилище и подпись. */
  cabinTitle: string;
  cabins: Record<string, string>;
  details: (t: Trip) => (string | undefined | false)[];
  tops: { title: string; value: (t: Trip) => string | undefined }[];
  comparisons: (s: Stats) => Comparison[];
  achievements: (s: Stats, longest: number) => Achievement[];
}

const TRANSSIB_KM = 9288;
const goal = (icon: string, title: string, hint: string, value: number, target: number): Achievement => ({
  icon, title, hint, value, goal: target,
});
const share = (icon: string, value: number, whole: number, one: string, many: string): Comparison => {
  const times = value / whole;
  return times >= 1
    ? { icon, html: `<b>${num(times, 1)}</b> ${many}`, part: times % 1 || 1 }
    : { icon, html: `<b>${num(times * 100, times < 0.1 ? 1 : 0)}%</b> ${one}`, part: times };
};
const onWay = (s: Stats, where: string): Comparison => ({
  icon: '⏱', html: `<b>${duration(s.hours)}</b> ${where}, это ${num(s.hours / 24, 1)} суток`, part: s.hours / 168,
});

const plane: Mode = {
  id: 'plane',
  measure: planeMeasure,
  color: '43,140,255',
  maxZoom: 1,
  texts: {
    start: 'Самолёт', map: 'Мои полёты', list: 'Полёты', add: 'Добавить полёт', edit: 'Полёт', fresh: 'Новый полёт',
    remove: 'Удалить полёт', removeAsk: 'Удалить этот полёт?', removed: 'Полёт удалён',
    emptyMap: 'Добавьте первый полёт, и он появится на планете.', emptyList: 'Здесь появятся ваши полёты.',
    emptyStats: 'Статистика появится после первого полёта.', futureOnly: 'Статистика появится после первого состоявшегося полёта.',
    note: 'Время примерное: считается по расстоянию.', onWay: 'в воздухе',
  },
  count: (n) => plural(n, 'полёт', 'полёта', 'полётов'),
  cabinTitle: 'Класс',
  cabins: { economy: 'Эконом', comfort: 'Комфорт', business: 'Бизнес', first: 'Первый' },
  details: (t) => [t.airline, t.number, t.aircraft, t.cabin && plane.cabins[t.cabin], t.seat && `место ${t.seat}`],
  tops: [
    { title: 'Авиакомпании', value: (t) => t.airline },
    { title: 'Самолёты', value: (t) => t.aircraft },
    { title: 'Класс обслуживания', value: (t) => t.cabin && plane.cabins[t.cabin] },
  ],
  comparisons: (s) => [
    share('🌍', s.km, EARTH_KM, 'витка вокруг Земли', 'витка вокруг Земли'),
    share('🌙', s.km, MOON_KM, 'пути до Луны', 'пути до Луны'),
    onWay(s, 'в воздухе'),
  ],
  achievements: (s, longest) => [
    goal('🛫', 'Первый взлёт', '1 полёт', s.trips, 1),
    goal('🎒', 'Лёгок на подъём', '10 полётов', s.trips, 10),
    goal('🧳', 'Живу в аэропорту', '50 полётов', s.trips, 50),
    goal('🦅', 'Дальний перелёт', 'Полёт от 5 000 км', longest, 5000),
    goal('🏙', 'Горожанин мира', '10 городов', s.cities.length, 10),
    goal('🗺', 'Пять флагов', '5 стран', s.countriesCounted, 5),
    goal('🌐', 'Десять флагов', '10 стран', s.countriesCounted, 10),
    goal('🧭', 'Три континента', '3 континента', s.continents.length, 3),
    goal('🌍', 'Кругосветка', `${num(EARTH_KM)} км`, s.km, EARTH_KM),
    goal('🚀', 'Сто тысяч', `${num(100000)} км`, s.km, 100000),
    goal('🌙', 'До Луны', `${num(MOON_KM)} км`, s.km, MOON_KM),
    goal('⏱', 'Неделя в небе', '168 часов', s.hours, 168),
  ],
};

const train: Mode = {
  id: 'train',
  measure: trainMeasure,
  color: '46,196,126',
  maxZoom: 14,
  texts: {
    start: 'Поезд', map: 'Мои поезда', list: 'Поездки', add: 'Добавить поездку', edit: 'Поездка', fresh: 'Новая поездка',
    remove: 'Удалить поездку', removeAsk: 'Удалить эту поездку?', removed: 'Поездка удалена',
    emptyMap: 'Добавьте первую поездку, и она появится на планете.', emptyList: 'Здесь появятся ваши поездки на поезде.',
    emptyStats: 'Статистика появится после первой поездки.', futureOnly: 'Статистика появится после первой состоявшейся поездки.',
    note: 'Если расстояние или время не указаны в поездке, они считаются примерно.', onWay: 'в пути',
  },
  count: (n) => plural(n, 'поездка', 'поездки', 'поездок'),
  cabinTitle: 'Тип вагона',
  cabins: { sitting: 'Сидячий', open: 'Плацкарт', coupe: 'Купе', lux: 'СВ' },
  details: (t) => [
    t.train, t.number && `№ ${t.number}`, t.cabin && train.cabins[t.cabin],
    t.carriage && `вагон ${t.carriage}`, t.seat && `место ${t.seat}`, t.minutes ? duration(t.minutes / 60) : undefined,
  ],
  tops: [
    { title: 'Поезда', value: (t) => t.train },
    { title: 'Типы вагонов', value: (t) => t.cabin && train.cabins[t.cabin] },
  ],
  comparisons: (s) => [
    share('🛤', s.km, TRANSSIB_KM, 'длины Транссиба', 'длины Транссиба'),
    share('🌍', s.km, EARTH_KM, 'витка вокруг Земли', 'витка вокруг Земли'),
    onWay(s, 'в поездах'),
  ],
  achievements: (s, longest) => [
    goal('🚂', 'Первый гудок', '1 поездка', s.trips, 1),
    goal('🎫', 'Постоянный пассажир', '10 поездок', s.trips, 10),
    goal('🚉', 'Свой на вокзале', '50 поездок', s.trips, 50),
    goal('🌄', 'Дальнего следования', 'Поездка от 1 000 км', longest, 1000),
    goal('🏙', 'Город за городом', '10 городов', s.cities.length, 10),
    goal('📍', 'Вся карта в точках', '25 городов', s.cities.length, 25),
    goal('🛂', 'Через границу', '2 страны', s.countriesCounted, 2),
    goal('🗺', 'Пять флагов', '5 стран', s.countriesCounted, 5),
    goal('☕', 'Сутки в пути', '24 часа', s.hours, 24),
    goal('🌙', 'Неделя на рельсах', '168 часов', s.hours, 168),
    goal('🛤', 'Транссиб', `${num(TRANSSIB_KM)} км`, s.km, TRANSSIB_KM),
    goal('🌍', 'Кругосветка', `${num(EARTH_KM)} км`, s.km, EARTH_KM),
  ],
};

export const MODES: Record<ModeId, Mode> = { plane, train };
