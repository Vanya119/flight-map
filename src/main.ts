import './style.css';
import type { ModeId, Place, Trip } from './types.ts';
import { Globe, type Route } from './globe.ts';
import { countries, loadTrainDirectory, planeDirectory, type Directory } from './places.ts';
import { WORLD_COUNTRIES, computeStats, isPlanned, tally, tripKm, yearsOf, type Bucket, type Dict } from './stats.ts';
import { MODES, type Comparison } from './modes.ts';
import { dateLabel, esc, km, num, plural, todayIso } from './format.ts';
import { confirmDialog, haptic, initTelegram, setBack } from './telegram.ts';
import { deleteTrip, loadTrips, saveTrip } from './storage.ts';
import { openForm, placeNote } from './form.ts';
import { updateIfStale } from './update.ts';

type Tab = 'map' | 'list' | 'stats';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const CONTINENTS: Record<string, string> = {
  EU: 'Европа', AS: 'Азия', AF: 'Африка', NA: 'Северная Америка', SA: 'Южная Америка', OC: 'Австралия и Океания', AN: 'Антарктида',
};

let store: Record<ModeId, Trip[]> = { plane: [], train: [] };
let directories: Record<ModeId, Directory> | null = null;
/** null означает стартовый экран. */
let modeId: ModeId | null = null;
let tab: Tab = 'map';
let year: string | null = null;
let metric: 'km' | 'trips' = 'km';
let picked: Place | null = null;
let state: 'loading' | 'error' | 'ready' = 'loading';

initTelegram();
const globe = new Globe($<HTMLCanvasElement>('globe'));
globe.onSelect = (place) => { picked = place; renderSummary(); };

const mode = () => MODES[modeId ?? 'plane'];
const trips = () => (modeId ? store[modeId] : []);
const placesOf = (id: ModeId) => directories?.[id].places ?? new Map<string, Place>();
const places = () => placesOf(mode().id);
const dictOf = (id: ModeId): Dict => ({ places: placesOf(id), countries, measure: MODES[id].measure });
const dict = () => dictOf(mode().id);
const pastOf = (list: Trip[]) => { const t = todayIso(); return list.filter((f) => !isPlanned(f, t)); };
const inYear = (f: Trip) => !year || f.date.startsWith(year);
const flag = (code: string) =>
  countries.get(code)?.isoNum ? String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '';
const word = {
  countries: (n: number) => plural(n, 'страна', 'страны', 'стран'),
  cities: (n: number) => plural(n, 'город', 'города', 'городов'),
};
const counted = (n: number) => `${num(n)} ${mode().count(n)}`;

let toastTimer = 0;
function toast(text: string) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('on'), 2600);
}

const toRoute = (f: Trip, id: ModeId = mode().id): Route | null => {
  const from = placesOf(id).get(f.from);
  const to = placesOf(id).get(f.to);
  return from && to ? { from, to, planned: isPlanned(f, todayIso()) } : null;
};

/** В разделе показываем его маршруты за выбранный период, на главном экране все маршруты обоих разделов. */
function updateGlobe() {
  const routes: Route[] = [];
  const visited = new Set<string>();
  for (const id of modeId ? [modeId] : (['plane', 'train'] as const))
    for (const f of store[id].filter(inYear)) {
      const route = toRoute(f, id);
      if (!route) continue;
      routes.push(modeId ? route : { ...route, color: MODES[id].color, flip: id === 'train' });
      if (route.planned) continue;
      for (const place of [route.from, route.to]) {
        const iso = countries.get(place.country)?.isoNum;
        if (iso) visited.add(iso);
      }
    }
  globe.setData(routes, visited);
}

const ICONS: Record<ModeId, string> = {
  plane: '<svg viewBox="0 0 24 24"><path d="M21.500 12c0-.9-1-1.500-2.200-1.500h-4L11 3H9l2 7.500H6.500L4.700 8H3l1 4-1 4h1.700l1.800-2.500H11L9 21h2l4.300-7.500h4c1.200 0 2.200-.6 2.200-1.500Z"/></svg>',
  train: '<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="M8 2.500h8a3.500 3.500 0 0 1 3.500 3.500v9a3.500 3.500 0 0 1-2.700 3.400l1.700 3.100h-2.200L14.700 18.500H9.300L7.700 21.500H5.500l1.700-3.100A3.500 3.500 0 0 1 4.500 15V6A3.500 3.500 0 0 1 8 2.500Zm-1.300 4v4.300h10.600V6.500H6.700Zm1.800 9.700a1.400 1.400 0 1 0 0-2.800 1.400 1.400 0 0 0 0 2.800Zm7 0a1.400 1.400 0 1 0 0-2.800 1.400 1.400 0 0 0 0 2.800Z"/></svg>',
};

function renderStart() {
  const line = (id: ModeId) => {
    if (state === 'loading') return 'Загружаю…';
    const done = pastOf(store[id]);
    if (!done.length) return store[id].length ? 'Скоро в путь' : 'Пока пусто';
    const s = computeStats(done, null, dictOf(id));
    return `${km(s.km)}<br>${s.trips} ${MODES[id].count(s.trips)}`;
  };
  $('start').innerHTML = `<h1 id="start-title">Мои путешествия</h1>
    <div class="choices">${(['plane', 'train'] as const)
      .map((id) => `<button class="choice" data-mode="${id}" ${state === 'ready' ? '' : 'disabled'}>${ICONS[id]}<strong>${MODES[id].texts.start}</strong><span>${line(id)}</span></button>`)
      .join('')}</div>${
      state === 'error' ? '<div class="failed"><p>Не удалось загрузить данные. Проверьте интернет.</p><button class="primary" data-retry>Повторить</button></div>' : ''}`;
}

function render() {
  document.body.dataset.mode = modeId ?? 'start';
  document.body.dataset.tab = tab;
  $('start').hidden = modeId !== null;
  for (const id of ['top', 'summary', 'tabs']) $(id).hidden = modeId === null;
  const page = $('page');
  const pageScroll = page.scrollTop;
  page.hidden = modeId === null || tab === 'map';
  updateGlobe();
  if (!modeId) {
    renderStart();
    return;
  }

  const { texts } = mode();
  const years = yearsOf(trips());
  if (year && !years.includes(year)) year = null;
  $('title').textContent = tab === 'stats' ? 'Статистика' : texts.map;
  $('list-label').textContent = texts.list;
  $('add').setAttribute('aria-label', texts.add);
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
  if (tab === 'list') page.innerHTML = listHtml();
  if (tab === 'stats') page.innerHTML = statsHtml();
  page.scrollTop = pageScroll;
  renderSummary();
}

function renderSummary() {
  if (!modeId) return;
  const el = $('summary');
  const { texts } = mode();
  if (!trips().length)
    el.innerHTML = `<p>${texts.emptyMap}</p><button class="primary" data-add>${texts.add}</button>`;
  else if (picked) {
    const n = trips().filter((f) => inYear(f) && (f.from === picked!.code || f.to === picked!.code)).length;
    el.innerHTML = `<div class="place"><strong>${esc(picked.name)}</strong><span>${flag(picked.country)} ${esc(placeNote(picked))} · ${counted(n)}</span></div>`;
  } else {
    const s = computeStats(pastOf(trips()), year, dict());
    el.innerHTML = `<button class="totals" data-goto="stats"><strong>${km(s.km)}</strong><span>${counted(s.trips)} · ${s.cities.length} ${word.cities(s.cities.length)} · ${s.countriesCounted} ${word.countries(s.countriesCounted)}</span></button>`;
  }
}

const emptyHtml = (text: string) =>
  `<div class="empty"><p>${text}</p><button class="primary" data-add>${mode().texts.add}</button></div>`;

function listHtml(): string {
  if (!trips().length) return emptyHtml(mode().texts.emptyList);
  const today = todayIso();
  const list = trips().filter(inYear).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  return yearsOf(list)
    .map((y) => {
      const items = list.filter((f) => f.date.startsWith(y));
      return `<section><h2>${y}<small>${counted(items.length)}</small></h2>${items.map((f) => {
        const [a, b] = [places().get(f.from), places().get(f.to)];
        const details = mode().details(f).filter(Boolean).join(' · ');
        const about = modeId === 'train' && !f.km ? '≈\u00a0' : '';
        return `<button class="card trip" data-trip="${esc(f.id)}">
          <span class="line"><strong>${esc(a?.name ?? f.from)} → ${esc(b?.name ?? f.to)}</strong><b>${about}${km(tripKm(f, dict()))}</b></span>
          <span class="muted">${dateLabel(f.date)}${isPlanned(f, today) ? '<i class="badge">предстоит</i>' : ''}</span>
          ${details ? `<span class="muted">${esc(details)}</span>` : ''}</button>`;
      }).join('')}</section>`;
    })
    .join('');
}

const tile = (value: string, label: string) => `<div class="tile"><strong>${value}</strong><span>${label}</span></div>`;

function chartHtml(buckets: Bucket[]): string {
  const max = Math.max(...buckets.map((b) => b[metric]), 1);
  const label = (b: Bucket) => `${b.full}: ${km(b.km)}, ${counted(b.trips)}`;
  const last = [...buckets].reverse().find((b) => b.trips) ?? buckets[0];
  return `<section class="card"><div class="card-head"><h2>${year ? 'По месяцам' : 'По годам'}</h2>
    <div class="switch"><button data-metric="km" aria-pressed="${metric === 'km'}">Километры</button><button data-metric="trips" aria-pressed="${metric === 'trips'}">${mode().texts.list}</button></div></div>
    <p class="readout" aria-live="polite">${label(last)}</p>
    <div class="chart">${buckets.map((b) =>
      `<button class="bar" data-label="${label(b)}" aria-label="${label(b)}" aria-pressed="${b === last}"><span class="track"><i style="height:${b[metric] ? Math.max((b[metric] / max) * 100, 2) : 0}%"></i></span><em>${b.label}</em></button>`,
    ).join('')}</div></section>`;
}

function topHtml(title: string, values: (string | undefined)[]): string {
  const items = tally(values);
  if (!items.length) return '';
  return `<section class="card"><h2>${title}</h2>${items.slice(0, 5).map((i) =>
    `<div class="top"><span>${esc(i.name)}</span><b>${i.count}</b><i style="width:${(i.count / items[0].count) * 100}%"></i></div>`).join('')}</section>`;
}

const compareHtml = (rows: Comparison[], note: string) => `<section class="card"><h2>Много это или мало</h2>${rows
  .map((r) => `<div class="compare"><span aria-hidden="true">${r.icon}</span><div><p>${r.html}</p><div class="meter"><i style="width:${Math.min(r.part, 1) * 100}%"></i></div></div></div>`)
  .join('')}<p class="note">${note}</p></section>`;

function statsHtml(): string {
  const { texts } = mode();
  const all = pastOf(trips());
  if (!all.length) return emptyHtml(trips().length ? texts.futureOnly : texts.emptyStats);
  const s = computeStats(all, year, dict());
  if (!s.trips) return `<div class="empty"><p>За ${year} год пока ничего нет: все поездки ещё впереди.</p></div>`;
  const shown = all.filter(inYear);
  const longest = Math.max(0, ...all.map((f) => tripKm(f, dict())));
  const names = s.countries
    .map((c) => ({ c, name: countries.get(c)?.name ?? c }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const awards = mode().achievements(year ? computeStats(all, null, dict()) : s, longest);
  const done = awards.filter((a) => a.value >= a.goal).length;
  return `
    <section class="hero"><strong>${km(s.km)}</strong><span>${counted(s.trips)} ${year ? `за ${year} год` : 'за всё время'}</span></section>
    <div class="tiles">
      ${tile(num(s.cities.length), word.cities(s.cities.length))}
      ${tile(num(s.countriesCounted), word.countries(s.countriesCounted))}
      ${tile(num(s.continents.length), plural(s.continents.length, 'континент', 'континента', 'континентов'))}
      ${tile(`${num((s.countriesCounted / WORLD_COUNTRIES) * 100, 1)}%`, 'стран мира')}
    </div>
    ${chartHtml(s.buckets)}
    ${compareHtml(mode().comparisons(s), texts.note)}
    <section class="card"><h2>География</h2>
      <p class="muted">${s.continents.map((c) => CONTINENTS[c]).join(', ')}</p>
      <div class="flags">${names.map(({ c, name }) => `<span>${flag(c)} ${esc(name)}</span>`).join('')}</div></section>
    ${mode().tops.map((t) => topHtml(t.title, shown.map(t.value))).join('')}
    <section class="card"><div class="card-head"><h2>Достижения за всё время</h2><span class="muted">${done} из ${awards.length}</span></div>
      <div class="awards">${awards.map((a) => {
        const ok = a.value >= a.goal;
        return `<div class="award ${ok ? 'ok' : ''}"><span aria-hidden="true">${a.icon}</span><b>${a.title}</b><small>${a.hint}</small>${
          ok ? '<small class="got">✓ Получено</small>' : `<div class="meter"><i style="width:${(a.value / a.goal) * 100}%"></i></div>`}</div>`;
      }).join('')}</div></section>`;
}

/** Кнопка «Назад» в Telegram: форма → раздел → карта → стартовый экран. */
const updateBack = () => setBack(!modeId ? null : tab === 'map' ? goHome : () => go('map'));

function go(next: Tab) {
  tab = next;
  haptic.tap();
  render();
  $('page').scrollTop = 0;
  updateBack();
}

/** Главный экран: планета целиком, повёрнутая к маршрутам. */
function showAll() {
  globe.setLook(MODES.plane.color, 'plane', 1);
  globe.setIdle(true);
  globe.overview();
}

function goHome() {
  modeId = null;
  tab = 'map';
  year = null;
  haptic.tap();
  render();
  globe.setInsets(90, innerHeight * 0.4);
  showAll();
  updateBack();
}

function enter(next: ModeId) {
  modeId = next;
  globe.setLook(mode().color, next, mode().maxZoom);
  globe.setIdle(false);
  go('map');
  measure();
  globe.overview();
}

function closeForm() {
  $('form-root').innerHTML = '';
  updateBack();
}

function showForm(trip?: Trip) {
  if (!modeId || !directories) return;
  const id = modeId;
  const recent = [...new Set([...trips()].sort((a, b) => b.date.localeCompare(a.date)).flatMap((f) => [f.to, f.from]))]
    .map((c) => places().get(c)).filter((p): p is Place => Boolean(p)).slice(0, 5);
  setBack(closeForm);
  openForm($('form-root'), {
    mode: mode(), directory: directories[id], trip, recent, onClose: closeForm,
    onSave: async (f) => {
      await saveTrip(id, f);
      store[id] = [...store[id].filter((x) => x.id !== f.id), f];
      haptic.success();
      closeForm();
      if (year && !f.date.startsWith(year)) year = null;
      if (trip) {
        render();
        toast('Изменения сохранены');
        return;
      }
      go('map');
      const route = toRoute(f);
      if (route) globe.playRoute(route);
    },
    onDelete: async (f) => {
      if (!(await confirmDialog(mode().texts.removeAsk))) return;
      await deleteTrip(id, f.id);
      store[id] = store[id].filter((x) => x.id !== f.id);
      closeForm();
      render();
      toast(mode().texts.removed);
    },
  });
}

document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.mode) enter(d.mode as ModeId);
  else if (b.id === 'home') goHome();
  else if (d.tab) go(d.tab as Tab);
  else if (d.goto) go(d.goto as Tab);
  else if (b.id === 'add' || 'add' in d) showForm();
  else if ('retry' in d) start();
  else if (d.trip) showForm(trips().find((f) => f.id === d.trip));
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

function measure() {
  if (!modeId) globe.setInsets(90, innerHeight * 0.4);
  else if (tab === 'map')
    globe.setInsets($('top').getBoundingClientRect().bottom + 8, innerHeight - $('summary').getBoundingClientRect().top + 8);
}
const watcher = new ResizeObserver(measure);
watcher.observe($('top'));
watcher.observe($('summary'));
addEventListener('resize', measure);

async function start() {
  state = 'loading';
  render();
  try {
    const [loaded, trainDirectory] = await Promise.all([loadTrips(), loadTrainDirectory()]);
    store = loaded;
    directories = { plane: planeDirectory, train: trainDirectory };
    state = 'ready';
  } catch {
    state = 'error';
  }
  render();
  if (!modeId) showAll();
}
goHome();
start();

// Обновляемся только на главном экране, чтобы не прервать заполнение формы.
const checkUpdate = () => updateIfStale(() => modeId === null);
checkUpdate();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkUpdate();
});
