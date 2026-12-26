import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { computeStats, continentOf, distance, isPlanned, planeMeasure, trainMeasure } from '../src/stats.ts';
import { duration, esc, normalize, plural } from '../src/format.ts';
import type { Country, Place, Trip } from '../src/types.ts';

const raw = JSON.parse(readFileSync(new URL('../src/data/places.json', import.meta.url), 'utf8'));
const places = new Map<string, Place>(raw.cities.map((c: any) => [c[0], {
  code: c[0], name: c[1], nameEn: c[2], country: c[3], lat: c[4], lon: c[5], weight: c[6], airports: c[7],
}]));
const countries = new Map<string, Country>(Object.entries(raw.countries).map(([k, v]: any) => [k, {
  name: v[0], isoNum: v[1], continent: v[2], counted: v[3] === 1,
}]));
const dict = { places, countries, measure: planeMeasure };
const f = (id: string, from: string, to: string, date: string): Trip => ({ id, from, to, date });
const near = (a: number, b: number, tolerance: number) => assert.ok(Math.abs(a - b) < tolerance, `${a} ≈ ${b}`);

test('расстояния совпадают с известными', () => {
  near(distance(places.get('MOW')!, places.get('LED')!), 634, 10);
  near(distance(places.get('MOW')!, places.get('SHA')!), 6820, 40);
  near(distance({ lat: 0, lon: 179 }, { lat: 0, lon: -179 }), 222.4, 1);
});

test('статистика за всё время и за год', () => {
  const list = [f('1', 'MOW', 'LED', '2023-05-01'), f('2', 'LED', 'SHA', '2025-07-10'), f('3', 'SHA', 'TYO', '2025-07-20')];
  const all = computeStats(list, null, dict);
  assert.equal(all.trips, 3);
  assert.equal(all.cities.length, 4);
  assert.equal(all.countriesCounted, 3);
  assert.deepEqual(all.continents.sort(), ['AS', 'EU']);
  assert.deepEqual(all.buckets.map((b) => [b.label, b.trips]), [['2023', 1], ['2024', 0], ['2025', 2]]);
  near(all.buckets.reduce((s, b) => s + b.km, 0), all.km, 0.001);
  const y = computeStats(list, '2025', dict);
  assert.equal(y.trips, 2);
  assert.equal(y.buckets.length, 12);
  assert.equal(y.buckets[6].trips, 2);
});

test('пустая статистика не ломается', () => {
  const s = computeStats([], null, dict);
  assert.equal(s.km, 0);
  assert.deepEqual(s.buckets, []);
});

test('континенты России и список 195 стран', () => {
  assert.equal(continentOf(places.get('VVO')!, countries.get('RU')), 'AS');
  assert.equal(continentOf(places.get('LED')!, countries.get('RU')), 'EU');
  assert.ok([...countries.values()].filter((c) => c.counted).length <= 195);
});

test('сегодняшний полёт уже считается, завтрашний нет', () => {
  assert.equal(isPlanned(f('1', 'MOW', 'LED', '2026-01-01'), '2026-01-01'), false);
  assert.equal(isPlanned(f('1', 'MOW', 'LED', '2026-01-02'), '2026-01-01'), true);
});

test('поезд: оценка, точные данные и скоростные поезда', () => {
  const rail = { ...dict, measure: trainMeasure };
  const trip = f('1', 'MOW', 'LED', '2025-01-01');
  const estimate = computeStats([trip], null, rail);
  near(estimate.km, 634 * 1.2, 12);
  const exact = computeStats([{ ...trip, km: 650, minutes: 230 }], null, rail);
  assert.equal(exact.km, 650);
  near(exact.hours, 230 / 60, 0.001);
  assert.ok(computeStats([{ ...trip, train: 'Сапсан' }], null, rail).hours < estimate.hours / 2);
});

test('города для поездов: структура и страны', () => {
  const rows = JSON.parse(readFileSync(new URL('../src/data/train-places.json', import.meta.url), 'utf8'));
  assert.equal(new Set(rows.map((r: any) => r[0])).size, rows.length);
  for (const name of ['Москва', 'Тверь', 'Тула', 'Владимир', 'Минск', 'Берлин']) assert.ok(rows.some((r: any) => r[1] === name), name);
  assert.deepEqual([...new Set(rows.map((r: any) => r[3]))].filter((c: any) => !countries.has(c)), []);
});

test('форматирование', () => {
  assert.deepEqual([1, 2, 5, 11, 21, 112].map((n) => plural(n, 'а', 'б', 'в')), ['а', 'б', 'в', 'в', 'а', 'в']);
  assert.equal(duration(1.999), '2\u00a0ч');
  assert.equal(normalize('Орёл'), 'орел');
  assert.equal(normalize('Йошкар-Ола'), 'йошкар-ола');
  assert.equal(normalize('São Paulo'), 'sao paulo');
  assert.equal(esc('<b>"&'), '&lt;b&gt;&quot;&amp;');
});
