import type { Cabin, Flight, Place } from './types.ts';
import { airlineByCode, countries, places, searchAirlines, searchPlaces } from './places.ts';
import { airtime, distance } from './stats.ts';
import { duration, esc, km, normalize, todayIso } from './format.ts';
import { haptic } from './telegram.ts';
import { newId } from './storage.ts';

export const CABINS: Record<Cabin, string> = {
  economy: 'Эконом', comfort: 'Комфорт', business: 'Бизнес', first: 'Первый',
};
const AIRCRAFT = [
  'Airbus A220', 'Airbus A319', 'Airbus A320', 'Airbus A320neo', 'Airbus A321', 'Airbus A321neo', 'Airbus A330',
  'Airbus A340', 'Airbus A350', 'Airbus A380', 'ATR 42', 'ATR 72', 'Boeing 737', 'Boeing 737 MAX', 'Boeing 747',
  'Boeing 757', 'Boeing 767', 'Boeing 777', 'Boeing 787 Dreamliner', 'Bombardier CRJ', 'COMAC C919', 'De Havilland Dash 8',
  'Embraer E170', 'Embraer E190', 'Embraer E195', 'Sukhoi Superjet 100', 'Ан-24', 'Ил-96', 'МС-21', 'Ту-204', 'Як-42',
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

export interface FormOptions {
  flight?: Flight;
  recent: Place[];
  onSave: (f: Flight) => Promise<void>;
  onDelete: (f: Flight) => Promise<void>;
  onClose: () => void;
}

export function openForm(root: HTMLElement, { flight, recent, onSave, onDelete, onClose }: FormOptions) {
  const chosen: Record<'from' | 'to', Place | undefined> = {
    from: flight && places.get(flight.from),
    to: flight && places.get(flight.to),
  };
  const v = (s?: string) => esc(s ?? '');
  const extra = Boolean(flight && (flight.airline || flight.number || flight.aircraft || flight.cabin || flight.seat));
  root.innerHTML = `
  <form class="sheet" novalidate autocomplete="off" role="dialog" aria-modal="true" aria-labelledby="form-title">
    <div class="sheet-head"><h2 id="form-title">${flight ? 'Полёт' : 'Новый полёт'}</h2><button type="button" class="close" aria-label="Закрыть">✕</button></div>
    <div class="route">
      <label class="field">Откуда<input name="from" placeholder="Город или код аэропорта" value="${v(chosen.from?.name)}" enterkeyhint="next"></label>
      <label class="field">Куда<input name="to" placeholder="Город или код аэропорта" value="${v(chosen.to?.name)}" enterkeyhint="done"></label>
      <button type="button" class="swap" aria-label="Поменять города местами">⇅</button>
    </div>
    <p class="preview" aria-live="polite"></p>
    <label class="field">Дата<input name="date" type="date" min="1920-01-01" max="2100-12-31" value="${flight?.date ?? todayIso()}"></label>
    <details ${extra ? 'open' : ''}><summary>Рейс, самолёт и место</summary>
      <div class="pair">
        <label class="field">Номер рейса<input name="number" placeholder="SU 208" maxlength="10" value="${v(flight?.number)}"></label>
        <label class="field">Место<input name="seat" placeholder="14A" maxlength="5" value="${v(flight?.seat)}"></label>
      </div>
      <label class="field">Авиакомпания<input name="airline" placeholder="Аэрофлот" maxlength="60" value="${v(flight?.airline)}"></label>
      <label class="field">Самолёт<input name="aircraft" placeholder="Airbus A320" maxlength="60" value="${v(flight?.aircraft)}"></label>
      <fieldset class="cabins"><legend>Класс</legend>${Object.entries(CABINS)
        .map(([k, name]) => `<label><input type="radio" name="cabin" value="${k}" ${flight?.cabin === k ? 'checked' : ''}><span>${name}</span></label>`)
        .join('')}</fieldset>
    </details>
    <p class="error" role="alert"></p>
    <button class="primary" type="submit">${flight ? 'Сохранить' : 'Добавить полёт'}</button>
    ${flight ? '<button class="danger" type="button">Удалить полёт</button>' : ''}
  </form>`;

  const form = root.querySelector('form')!;
  const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  const preview = form.querySelector('.preview')!;
  const error = form.querySelector('.error')!;

  const refresh = () => {
    error.textContent = '';
    const { from, to } = chosen;
    if (!from || !to || from === to) {
      preview.textContent = '';
      return;
    }
    const d = distance(from, to);
    preview.textContent = `${km(d)} · примерно ${duration(airtime(d))} в воздухе`;
  };
  for (const side of ['from', 'to'] as const) {
    const el = input(side);
    el.addEventListener('input', () => { chosen[side] = undefined; refresh(); });
    attachSuggest(el, (q) => {
      const list = q && !chosen[side] ? searchPlaces(q) : recent;
      return list.map((p) => ({
        title: p.name,
        note: countries.get(p.country)?.name ?? '',
        tag: p.code,
        pick: () => { chosen[side] = p; el.value = p.name; refresh(); },
      }));
    });
  }
  attachSuggest(input('airline'), (q) =>
    searchAirlines(q).map((a) => ({ title: a.name, note: '', tag: a.code, pick: () => { input('airline').value = a.name; } })),
  );
  attachSuggest(input('aircraft'), (q) =>
    AIRCRAFT.filter((a) => q && normalize(a).includes(normalize(q))).slice(0, 5)
      .map((a) => ({ title: a, note: '', tag: '', pick: () => { input('aircraft').value = a; } })),
  );
  // «SU 208» подставляет авиакомпанию, если она ещё не указана.
  input('number').addEventListener('change', () => {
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
  form.querySelector('.danger')?.addEventListener('click', () => run(() => onDelete(flight!)));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const { from, to } = chosen;
    const date = input('date').value;
    const problem = !from ? 'Выберите город вылета из подсказок.'
      : !to ? 'Выберите город прилёта из подсказок.'
      : from === to ? 'Города вылета и прилёта совпадают.'
      : !/^\d{4}-\d\d-\d\d$/.test(date) || date < '1920-01-01' || date > '2100-12-31' ? 'Укажите дату полёта.' : '';
    if (problem) {
      error.textContent = problem;
      haptic.error();
      return;
    }
    const text = (name: string) => input(name).value.trim() || undefined;
    const cabin = (new FormData(form).get('cabin') as Cabin | null) ?? undefined;
    run(() => onSave({
      id: flight?.id ?? newId(), from: from!.code, to: to!.code, date,
      airline: text('airline'), number: text('number'), aircraft: text('aircraft'), cabin, seat: text('seat')?.toUpperCase(),
    }));
  });
  refresh();
}
