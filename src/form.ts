import type { Place, Trip } from './types.ts';
import type { Mode } from './modes.ts';
import { airlineByCode, countries, searchAirlines, type Directory } from './places.ts';
import { duration, esc, km, normalize, todayIso } from './format.ts';
import { haptic } from './telegram.ts';
import { newId } from './storage.ts';

const AIRCRAFT = [
  'Airbus A220', 'Airbus A319', 'Airbus A320', 'Airbus A320neo', 'Airbus A321', 'Airbus A321neo', 'Airbus A330',
  'Airbus A340', 'Airbus A350', 'Airbus A380', 'ATR 42', 'ATR 72', 'Boeing 737', 'Boeing 737 MAX', 'Boeing 747',
  'Boeing 757', 'Boeing 767', 'Boeing 777', 'Boeing 787 Dreamliner', 'Bombardier CRJ', 'COMAC C919', 'De Havilland Dash 8',
  'Embraer E170', 'Embraer E190', 'Embraer E195', 'Sukhoi Superjet 100', 'Ан-24', 'Ил-96', 'МС-21', 'Ту-204', 'Як-42',
];

const TRAINS = [
  'Сапсан', 'Ласточка', 'Стриж', 'Финист', 'Иволга', 'Красная стрела', 'Гранд Экспресс', 'Невский экспресс', 'Россия',
  'Арктика', 'Премиум', 'Двухэтажный', 'Электричка', 'Таврия', 'Afrosiyob', 'Talgo', 'Eurostar', 'TGV', 'ICE', 'Railjet', 'AVE',
  'Frecciarossa', 'Italo', 'Nightjet', 'Shinkansen', 'KTX', 'Fuxing',
];

interface Option { title: string; note: string; tag: string; pick: () => void }

/** Подсказки под полем ввода. */
function attachSuggest(input: HTMLInputElement, search: (q: string) => Option[]) {
  const list = document.createElement('ul');
  list.className = 'suggest';
  list.hidden = true;
  input.closest('.field')!.append(list);
  let options: Option[] = [];
  const close = () => { list.hidden = true; };
  const choose = (o?: Option) => {
    if (!o) return;
    o.pick();
    haptic.tap();
    close();
  };
  const show = () => {
    options = search(input.value);
    list.innerHTML = options
      .map((o, i) => `<li><button type="button" data-i="${i}"><span>${esc(o.title)}<small>${esc(o.note)}</small></span><b>${esc(o.tag)}</b></button></li>`)
      .join('');
    list.hidden = !options.length;
  };
  input.addEventListener('input', show);
  input.addEventListener('focus', () => { input.select(); show(); });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !list.hidden) {
      e.preventDefault();
      choose(options[0]);
      input.blur();
    }
  });
  // Не даём полю потерять фокус раньше, чем сработает нажатие.
  list.addEventListener('mousedown', (e) => e.preventDefault());
  list.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    choose(options[Number(b.dataset.i)]);
    input.blur();
  });
}

export const placeNote = (p: Place) => [p.region, countries.get(p.country)?.name].filter(Boolean).join(', ');

export interface FormOptions {
  mode: Mode;
  directory: Directory;
  trip?: Trip;
  recent: Place[];
  onSave: (t: Trip) => Promise<void>;
  onDelete: (t: Trip) => Promise<void>;
  onClose: () => void;
}

const planeFields = (t: Trip | undefined, v: (s?: string | number) => string) => `
      <div class="pair">
        <label class="field">Номер рейса<input name="number" placeholder="SU 208" maxlength="10" value="${v(t?.number)}"></label>
        <label class="field">Место<input name="seat" placeholder="14A" maxlength="5" value="${v(t?.seat)}"></label>
      </div>
      <label class="field">Авиакомпания<input name="airline" placeholder="Аэрофлот" maxlength="60" value="${v(t?.airline)}"></label>
      <label class="field">Самолёт<input name="aircraft" placeholder="Airbus A320" maxlength="60" value="${v(t?.aircraft)}"></label>`;

const trainFields = (t: Trip | undefined, v: (s?: string | number) => string) => `
      <label class="field">Поезд<input name="train" placeholder="Сапсан" maxlength="60" value="${v(t?.train)}"></label>
      <div class="triple">
        <label class="field">Номер поезда<input name="number" placeholder="752А" maxlength="10" value="${v(t?.number)}"></label>
        <label class="field">Вагон<input name="carriage" placeholder="5" maxlength="5" value="${v(t?.carriage)}"></label>
        <label class="field">Место<input name="seat" placeholder="21" maxlength="5" value="${v(t?.seat)}"></label>
      </div>
      <div class="triple">
        <label class="field">Расстояние, км<input name="km" inputmode="numeric" maxlength="5" value="${v(t?.km)}"></label>
        <label class="field">В пути, ч<input name="hours" inputmode="numeric" maxlength="3" placeholder="0" value="${v(t?.minutes && Math.floor(t.minutes / 60))}"></label>
        <label class="field">мин<input name="minutes" inputmode="numeric" maxlength="2" placeholder="0" value="${v(t?.minutes && t.minutes % 60)}"></label>
      </div>`;

export function openForm(root: HTMLElement, { mode, directory, trip, recent, onSave, onDelete, onClose }: FormOptions) {
  const isTrain = mode.id === 'train';
  const chosen: Record<'from' | 'to', Place | undefined> = {
    from: trip && directory.places.get(trip.from),
    to: trip && directory.places.get(trip.to),
  };
  const v = (s?: string | number) => esc(String(s ?? ''));
  const { id: _id, from: _from, to: _to, date: _date, ...optional } = trip ?? ({} as Trip);
  const extra = Object.values(optional).some(Boolean);
  root.innerHTML = `
  <form class="sheet" novalidate autocomplete="off" role="dialog" aria-modal="true" aria-labelledby="form-title">
    <div class="sheet-head"><h2 id="form-title">${trip ? mode.texts.edit : mode.texts.fresh}</h2><button type="button" class="close" aria-label="Закрыть">✕</button></div>
    <div class="route">
      <label class="field">Откуда<input name="from" placeholder="${isTrain ? 'Город' : 'Город или код аэропорта'}" value="${v(chosen.from?.name)}" enterkeyhint="next"></label>
      <label class="field">Куда<input name="to" placeholder="${isTrain ? 'Город' : 'Город или код аэропорта'}" value="${v(chosen.to?.name)}" enterkeyhint="done"></label>
      <button type="button" class="swap" aria-label="Поменять города местами">⇅</button>
    </div>
    <p class="preview" aria-live="polite"></p>
    <label class="field">Дата<input name="date" type="date" min="1920-01-01" max="2100-12-31" value="${trip?.date ?? todayIso()}"></label>
    <details ${extra ? 'open' : ''}><summary>${isTrain ? 'Поезд, вагон и время в пути' : 'Рейс, самолёт и место'}</summary>
${isTrain ? trainFields(trip, v) : planeFields(trip, v)}
      <fieldset class="cabins"><legend>${mode.cabinTitle}</legend>${Object.entries(mode.cabins)
        .map(([k, name]) => `<label><input type="radio" name="cabin" value="${k}" ${trip?.cabin === k ? 'checked' : ''}><span>${name}</span></label>`)
        .join('')}</fieldset>
    </details>
    <p class="error" role="alert"></p>
    <button class="primary" type="submit">${trip ? 'Сохранить' : mode.texts.add}</button>
    ${trip ? `<button class="danger" type="button">${mode.texts.remove}</button>` : ''}
  </form>`;

  const form = root.querySelector('form')!;
  const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  const preview = form.querySelector('.preview')!;
  const error = form.querySelector('.error')!;

  const text = (name: string) => input(name)?.value.trim() || undefined;
  const whole = (name: string) => Math.max(0, Math.round(Number(text(name)?.replace(/\s/g, '').replace(',', '.') ?? 0)));
  /** Дополнительные поля, общие для предпросмотра и сохранения. */
  const own = (): Partial<Trip> =>
    isTrain
      ? { train: text('train'), carriage: text('carriage'), km: whole('km') || undefined, minutes: whole('hours') * 60 + whole('minutes') || undefined }
      : { airline: text('airline'), aircraft: text('aircraft') };

  const refresh = () => {
    error.textContent = '';
    const { from, to } = chosen;
    if (!from || !to || from === to) {
      preview.textContent = '';
      return;
    }
    const draft = { ...own(), id: '', from: from.code, to: to.code, date: '' };
    const d = mode.measure.km(draft, from, to);
    const about = isTrain && !draft.km ? 'Примерно ' : '';
    const time = duration(mode.measure.hours(draft, d));
    preview.textContent = `${about}${km(d)} · ${draft.minutes ? '' : 'примерно '}${time} ${mode.texts.onWay}`;
  };
  for (const side of ['from', 'to'] as const) {
    const el = input(side);
    el.addEventListener('input', () => { chosen[side] = undefined; refresh(); });
    attachSuggest(el, (q) => {
      const list = q && !chosen[side] ? directory.search(q) : recent;
      return list.map((p) => ({
        title: p.name,
        note: placeNote(p),
        tag: isTrain ? '' : p.code,
        pick: () => { chosen[side] = p; el.value = p.name; refresh(); },
      }));
    });
  }
  const suggestFrom = (name: string, options: string[]) =>
    attachSuggest(input(name), (q) =>
      options.filter((a) => q && normalize(a).includes(normalize(q))).slice(0, 5)
        .map((a) => ({ title: a, note: '', tag: '', pick: () => { input(name).value = a; refresh(); } })),
    );
  if (isTrain) {
    suggestFrom('train', TRAINS);
    for (const name of ['train', 'km', 'hours', 'minutes']) input(name).addEventListener('input', refresh);
  } else {
    suggestFrom('aircraft', AIRCRAFT);
    attachSuggest(input('airline'), (q) =>
      searchAirlines(q).map((a) => ({ title: a.name, note: '', tag: a.code, pick: () => { input('airline').value = a.name; } })),
    );
  }
  // «SU 208» подставляет авиакомпанию, если она ещё не указана.
  input('number').addEventListener('change', () => {
    if (isTrain) return;
    const el = input('number');
    const m = el.value.trim().toUpperCase().match(/^([A-Z0-9]{2})[\s-]?(\d{1,4}[A-Z]?)$/);
    if (!m || /^\d\d$/.test(m[1])) return;
    el.value = `${m[1]} ${m[2]}`;
    const airline = airlineByCode(m[1]);
    if (airline && !input('airline').value) input('airline').value = airline.name;
  });

  form.querySelector('.swap')!.addEventListener('click', () => {
    [chosen.from, chosen.to] = [chosen.to, chosen.from];
    [input('from').value, input('to').value] = [input('to').value, input('from').value];
    haptic.tap();
    refresh();
  });
  form.querySelector('.close')!.addEventListener('click', onClose);

  let busy = false;
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    busy = true;
    form.classList.add('busy');
    try {
      await action();
    } catch {
      error.textContent = 'Не удалось сохранить изменения. Проверьте интернет и попробуйте ещё раз.';
      haptic.error();
    } finally {
      busy = false;
      form.classList.remove('busy');
    }
  };
  form.querySelector('.danger')?.addEventListener('click', () => run(() => onDelete(trip!)));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const { from, to } = chosen;
    const date = input('date').value;
    const problem = !from ? 'Выберите город отправления из подсказок.'
      : !to ? 'Выберите город прибытия из подсказок.'
      : from === to ? 'Города отправления и прибытия совпадают.'
      : !/^\d{4}-\d\d-\d\d$/.test(date) || date < '1920-01-01' || date > '2100-12-31' ? 'Укажите дату.'
      : isTrain && [whole('km'), whole('hours'), whole('minutes')].some(Number.isNaN) ? 'Расстояние и время укажите цифрами.' : '';
    if (problem) {
      error.textContent = problem;
      haptic.error();
      return;
    }
    const cabin = (new FormData(form).get('cabin') as string | null) ?? undefined;
    run(() => onSave({
      ...own(), id: trip?.id ?? newId(), from: from!.code, to: to!.code, date,
      number: text('number'), seat: text('seat')?.toUpperCase(), cabin,
    }));
  });
  refresh();
}
