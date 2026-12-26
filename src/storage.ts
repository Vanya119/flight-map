import type { ModeId, Trip } from './types.ts';
import { hasCloud, tg } from './telegram.ts';

// Одна поездка = один ключ. В CloudStorage до 1024 ключей на пользователя, общих для обоих разделов.
const PREFIX: Record<ModeId, string> = { plane: 'f_', train: 't_' };
const CHUNK = 100;

type Cb<T> = (error: string | Error | null, result?: T) => void;
const call = <T>(fn: (cb: Cb<T>) => void): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Telegram не ответил')), 10000);
    fn((error, result) => {
      clearTimeout(timer);
      if (error) reject(new Error(String(error)));
      else resolve(result as T);
    });
  });

interface Driver {
  keys(): Promise<string[]>;
  get(keys: string[]): Promise<Record<string, string>>;
  set(key: string, value: string): Promise<unknown>;
  remove(key: string): Promise<unknown>;
}

const cloud: Driver = {
  keys: () => call<string[]>((cb) => tg.CloudStorage.getKeys(cb as never)),
  get: (keys) => call<Record<string, string>>((cb) => tg.CloudStorage.getItems(keys, cb as never)),
  set: (k, v) => call((cb) => tg.CloudStorage.setItem(k, v, cb as never)),
  remove: (k) => call((cb) => tg.CloudStorage.removeItem(k, cb as never)),
};

const local: Driver = {
  keys: async () => Object.keys(localStorage),
  get: async (keys) => Object.fromEntries(keys.map((k) => [k, localStorage.getItem(k) ?? ''])),
  set: async (k, v) => localStorage.setItem(k, v),
  remove: async (k) => localStorage.removeItem(k),
};

const driver = () => (hasCloud() ? cloud : local);

function parse(id: string, value: string): Trip | null {
  try {
    const f = JSON.parse(value);
    return typeof f.from === 'string' && typeof f.to === 'string' && /^\d{4}-\d\d-\d\d$/.test(f.date)
      ? { ...f, id }
      : null;
  } catch {
    return null;
  }
}

export async function loadTrips(): Promise<Record<ModeId, Trip[]>> {
  const d = driver();
  const keys = (await d.keys()).filter((k) => Object.values(PREFIX).some((p) => k.startsWith(p)));
  const chunks: string[][] = [];
  for (let i = 0; i < keys.length; i += CHUNK) chunks.push(keys.slice(i, i + CHUNK));
  const entries = (await Promise.all(chunks.map((c) => d.get(c)))).flatMap((p) => Object.entries(p));
  const pick = (mode: ModeId) =>
    entries
      .filter(([k]) => k.startsWith(PREFIX[mode]))
      .map(([k, v]) => parse(k.slice(PREFIX[mode].length), v))
      .filter((t): t is Trip => t !== null);
  return { plane: pick('plane'), train: pick('train') };
}

export const saveTrip = (mode: ModeId, { id, ...rest }: Trip) => driver().set(PREFIX[mode] + id, JSON.stringify(rest));
export const deleteTrip = (mode: ModeId, id: string) => driver().remove(PREFIX[mode] + id);
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
