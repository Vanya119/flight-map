import './style.css';
import type { Cabin, Flight, Place } from './types.ts';
import { Globe, type Route } from './globe.ts';
import { countries, places } from './places.ts';
import {
  EARTH_KM, MOON_KM, WORLD_COUNTRIES, achievements, computeStats, flightKm, isPlanned, yearsOf,
  type Bucket, type Count, type Stats,
} from './stats.ts';
import { dateLabel, duration, esc, km, num, plural, todayIso } from './format.ts';
import { confirmDialog, haptic, initTelegram, setBack } from './telegram.ts';
import { deleteFlight, loadFlights, saveFlight } from './storage.ts';
import { CABINS, openForm } from './form.ts';

type Tab = 'map' | 'list' | 'stats';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const dict = { places, countries };
const CONTINENTS: Record<string, string> = {
  EU: 'Европа', AS: 'Азия', AF: 'Африка', NA: 'Северная Америка', SA: 'Южная Америка', OC: 'Австралия и Океания', AN: 'Антарктида',
};
const TITLES: Record<Tab, string> = { map: 'Моя карта', list: 'Мои полёты', stats: 'Статистика' };

let flights: Flight[] = [];
let tab: Tab = 'map';
let year: string | null = null;
let metric: 'km' | 'flights' = 'km';
let picked: Place | null = null;
let state: 'loading' | 'error' | 'ready' = 'loading';

initTelegram();
const globe = new Globe($<HTMLCanvasElement>('globe'));
globe.onSelect = (place) => { picked = place; renderSummary(); };

const past = () => { const t = todayIso(); return flights.filter((f) => !isPlanned(f, t)); };
const inYear = (f: Flight) => !year || f.date.startsWith(year);
const flag = (code: string) =>
  countries.get(code)?.isoNum ? String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '';
const word = {
  flights: (n: number) => plural(n, 'полёт', 'полёта', 'полётов'),
  countries: (n: number) => plural(n, 'страна', 'страны', 'стран'),
  cities: (n: number) => plural(n, 'город', 'города', 'городов'),
};

function toast(text: string) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('on');
  setTimeout(() => el.classList.remove('on'), 2600);
}

const toRoute = (f: Flight): Route | null => {
  const from = places.get(f.from);
  const to = places.get(f.to);
  return from && to ? { from, to, planned: isPlanned(f, todayIso()) } : null;
};

function updateGlobe() {
  const shown = flights.filter(inYear);
  const visited = new Set<string>();
  for (const f of past().filter(inYear))
    for (const c of [f.from, f.to]) {
      const iso = countries.get(places.get(c)?.country ?? '')?.isoNum;
      if (iso) visited.add(iso);
    }
  globe.setData(shown.map(toRoute).filter((r): r is Route => r !== null), visited);
}

function render() {
  const years = yearsOf(flights);
  if (year && !years.includes(year)) year = null;
  $('title').textContent = TITLES[tab];
  const scrolled = $('years').scrollLeft;
  $('years').innerHTML = years.length
    ? [null, ...years]
        .map((y) => `<button data-year="${y ?? ''}" aria-pressed="${y === year}">${y ?? 'За всё время'}</button>`)
        .join('')
    : '';
  $('years').scrollLeft = scrolled;
  document.querySelectorAll<HTMLElement>('#tabs [data-tab]').forEach((b) => {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  document.body.dataset.tab = tab;
  const page = $('page');
  const pageScroll = page.scrollTop;
  page.hidden = tab === 'map';
  if (tab === 'list') page.innerHTML = listHtml();
  if (tab === 'stats') page.innerHTML = statsHtml();
  page.scrollTop = pageScroll;
  renderSummary();
  updateGlobe();
}

function renderSummary() {
  const el = $('summary');
  if (state === 'loading') el.innerHTML = '<p>Загружаю полёты…</p>';
  else if (state === 'error')
    el.innerHTML = '<p>Не удалось загрузить полёты.</p><button class="primary" data-retry>Повторить</button>';
  else if (!flights.length)
    el.innerHTML = '<p>Добавьте первый полёт, и он появится на планете.</p><button class="primary" data-add>Добавить полёт</button>';
  else if (picked) {
    const n = flights.filter((f) => inYear(f) && (f.from === picked!.code || f.to === picked!.code)).length;
    el.innerHTML = `<div class="place"><strong>${esc(picked.name)}</strong><span>${flag(picked.country)} ${esc(countries.get(picked.country)?.name ?? '')} · ${n} ${word.flights(n)}</span></div>`;
  } else {
    const s = computeStats(past(), year, dict);
    el.innerHTML = `<button class="totals" data-goto="stats" aria-label="Открыть статистику"><strong>${km(s.km)}</strong><span>${s.flights} ${word.flights(s.flights)} · ${s.cities.length} ${word.cities(s.cities.length)} · ${s.countriesCounted} ${word.countries(s.countriesCounted)}</span></button>`;
  }
}

const emptyHtml = (text: string) => `<div class="empty"><p>${text}</p><button class="primary" data-add>Добавить полёт</button></div>`;

function listHtml(): string {
  if (state !== 'ready') return '<div class="empty"><p>Полёты ещё не загружены.</p></div>';
  if (!flights.length) return emptyHtml('Здесь появятся ваши полёты.');
  const today = todayIso();
  const list = flights.filter(inYear).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  return yearsOf(list)
    .map((y) => {
      const items = list.filter((f) => f.date.startsWith(y));
      return `<section><h2>${y}<small>${items.length} ${word.flights(items.length)}</small></h2>${items.map((f) => {
        const [a, b] = [places.get(f.from), places.get(f.to)];
        const details = [f.airline, f.number, f.aircraft, f.cabin && CABINS[f.cabin], f.seat && `место ${f.seat}`].filter(Boolean) as string[];
        return `<button class="card flight" data-flight="${esc(f.id)}">
          <span class="line"><strong>${esc(a?.name ?? f.from)} → ${esc(b?.name ?? f.to)}</strong><b>${km(flightKm(f, dict))}</b></span>
          <span class="muted">${dateLabel(f.date)}${isPlanned(f, today) ? '<i class="badge">предстоит</i>' : ''}</span>
          ${details.length ? `<span class="muted">${esc(details.join(' · '))}</span>` : ''}</button>`;
      }).join('')}</section>`;
    })
    .join('');
}

const tile = (value: string, label: string) => `<div class="tile"><strong>${value}</strong><span>${label}</span></div>`;

function chartHtml(buckets: Bucket[]): string {
  const max = Math.max(...buckets.map((b) => b[metric]), 1);
  const label = (b: Bucket) => `${b.full}: ${km(b.km)}, ${b.flights} ${word.flights(b.flights)}`;
  const last = [...buckets].reverse().find((b) => b.flights) ?? buckets[0];
  return `<section class="card"><div class="card-head"><h2>${year ? 'По месяцам' : 'По годам'}</h2>
    <div class="switch"><button data-metric="km" aria-pressed="${metric === 'km'}">Километры</button><button data-metric="flights" aria-pressed="${metric === 'flights'}">Полёты</button></div></div>
    <p class="readout" aria-live="polite">${label(last)}</p>
    <div class="chart">${buckets.map((b) =>
      `<button class="bar" data-label="${label(b)}" aria-label="${label(b)}" aria-pressed="${b === last}"><span class="track"><i style="height:${b[metric] ? Math.max((b[metric] / max) * 100, 2) : 0}%"></i></span><em>${b.label}</em></button>`,
    ).join('')}</div></section>`;
}

const topHtml = (title: string, items: Count[]) =>
  items.length
    ? `<section class="card"><h2>${title}</h2>${items.slice(0, 5).map((i) =>
        `<div class="top"><span>${esc(i.name)}</span><b>${i.count}</b><i style="width:${(i.count / items[0].count) * 100}%"></i></div>`).join('')}</section>`
    : '';

function compareHtml(s: Stats): string {
  const loops = s.km / EARTH_KM;
  const moon = (s.km / MOON_KM) * 100;
  const row = (icon: string, text: string, part: number) =>
    `<div class="compare"><span aria-hidden="true">${icon}</span><div><p>${text}</p><div class="meter"><i style="width:${Math.min(part, 1) * 100}%"></i></div></div></div>`;
  return `<section class="card"><h2>Много это или мало</h2>
    ${row('🌍', loops >= 1 ? `<b>${num(loops, 1)}</b> витка вокруг Земли` : `<b>${num(loops * 100, 0)}%</b> витка вокруг Земли`, loops >= 1 ? loops % 1 || 1 : loops)}
    ${row('🌙', moon >= 100 ? `<b>${num(moon / 100, 1)}</b> пути до Луны` : `<b>${num(moon, 1)}%</b> пути до Луны`, moon / 100)}
    ${row('⏱', `<b>${duration(s.hours)}</b> в воздухе, это ${num(s.hours / 24, 1)} суток`, s.hours / 168)}
    <p class="note">Время примерное: считается по расстоянию.</p></section>`;
}

function statsHtml(): string {
  if (state !== 'ready') return '<div class="empty"><p>Полёты ещё не загружены.</p></div>';
  const all = past();
  if (!all.length) return emptyHtml(flights.length ? 'Статистика появится после первого состоявшегося полёта.' : 'Статистика появится после первого полёта.');
  const s = computeStats(all, year, dict);
  const longest = Math.max(0, ...all.map((f) => flightKm(f, dict)));
  if (!s.flights) return `<div class="empty"><p>В ${year} году ещё не было состоявшихся полётов.</p></div>`;
  const names = s.countries
    .map((c) => ({ c, name: countries.get(c)?.name ?? c }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const awards = achievements(year ? computeStats(all, null, dict) : s, longest);
  const done = awards.filter((a) => a.value >= a.goal).length;
  return `
    <section class="hero"><strong>${km(s.km)}</strong><span>${s.flights} ${word.flights(s.flights)} ${year ? `за ${year} год` : 'за всё время'}</span></section>
    <div class="tiles">
      ${tile(num(s.cities.length), word.cities(s.cities.length))}
      ${tile(num(s.countriesCounted), word.countries(s.countriesCounted))}
      ${tile(num(s.continents.length), plural(s.continents.length, 'континент', 'континента', 'континентов'))}
      ${tile(`${num((s.countriesCounted / WORLD_COUNTRIES) * 100, 1)}%`, 'стран мира')}
    </div>
    ${chartHtml(s.buckets)}
    ${compareHtml(s)}
    <section class="card"><h2>География</h2>
      <p class="muted">${s.continents.map((c) => CONTINENTS[c]).join(', ')}</p>
      <div class="flags">${names.map(({ c, name }) => `<span>${flag(c)} ${esc(name)}</span>`).join('')}</div></section>
    ${topHtml('Авиакомпании', s.airlines)}
    ${topHtml('Самолёты', s.aircraft)}
    ${topHtml('Класс обслуживания', s.cabins.map((c) => ({ ...c, name: CABINS[c.name as Cabin] ?? c.name })))}
    <section class="card"><div class="card-head"><h2>Достижения за всё время</h2><span class="muted">${done} из ${awards.length}</span></div>
      <div class="awards">${awards.map((a) => {
        const ok = a.value >= a.goal;
        return `<div class="award ${ok ? 'ok' : ''}"><span aria-hidden="true">${a.icon}</span><b>${a.title}</b><small>${a.hint}</small>${
          ok ? '<small class="got">✓ Получено</small>' : `<div class="meter"><i style="width:${(a.value / a.goal) * 100}%"></i></div>`}</div>`;
      }).join('')}</div></section>`;
}

function go(next: Tab) {
  tab = next;
  haptic.tap();
  render();
  $('page').scrollTop = 0;
  setBack(tab === 'map' ? null : () => go('map'));
}

function closeForm() {
  $('form-root').innerHTML = '';
  setBack(tab === 'map' ? null : () => go('map'));
}

function showForm(flight?: Flight) {
  const recent = [...new Set([...flights].sort((a, b) => b.date.localeCompare(a.date)).flatMap((f) => [f.to, f.from]))]
    .map((c) => places.get(c)).filter((p): p is Place => Boolean(p)).slice(0, 5);
  setBack(closeForm);
  openForm($('form-root'), {
    flight, recent, onClose: closeForm,
    onSave: async (f) => {
      await saveFlight(f);
      flights = [...flights.filter((x) => x.id !== f.id), f];
      haptic.success();
      closeForm();
      if (year && !f.date.startsWith(year)) year = null;
      if (flight) {
        render();
        toast('Изменения сохранены');
        return;
      }
      go('map');
      const route = toRoute(f);
      if (route) globe.playRoute(route);
    },
    onDelete: async (f) => {
      if (!(await confirmDialog('Удалить этот полёт?'))) return;
      await deleteFlight(f.id);
      flights = flights.filter((x) => x.id !== f.id);
      closeForm();
      render();
      toast('Полёт удалён');
    },
  });
}

document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.tab) go(d.tab as Tab);
  else if (d.goto) go(d.goto as Tab);
  else if (b.id === 'add' || 'add' in d) { if (state === 'ready') showForm(); }
  else if ('retry' in d) start();
  else if (d.flight) showForm(flights.find((f) => f.id === d.flight));
  else if (d.year !== undefined) {
    year = d.year || null;
    haptic.tap();
    render();
    globe.overview();
  } else if (d.metric) {
    metric = d.metric as typeof metric;
    haptic.tap();
    render();
  } else if (d.label) {
    document.querySelectorAll('.bar').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    document.querySelector('.readout')!.textContent = d.label;
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('form-root').childElementCount) closeForm();
});

const measure = () => {
  if (tab !== 'map') return;
  globe.setInsets($('top').getBoundingClientRect().bottom + 8, innerHeight - $('summary').getBoundingClientRect().top + 8);
};
const watcher = new ResizeObserver(measure);
watcher.observe($('top'));
watcher.observe($('summary'));
addEventListener('resize', measure);

async function start() {
  state = 'loading';
  render();
  try {
    flights = await loadFlights();
    state = 'ready';
  } catch {
    state = 'error';
  }
  render();
  globe.overview();
}
start();
