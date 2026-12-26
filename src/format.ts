export const normalize = (s: string) =>
  s.toLowerCase().replace(/ё/g, 'е').normalize('NFD').replace(/(?<=[a-z])[\u0300-\u036f]/g, '').normalize('NFC').trim();

export const num = (n: number, digits = 0) =>
  n.toLocaleString('ru-RU', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

export const km = (n: number) => `${num(Math.round(n))}\u00a0км`;

/** plural(5, 'полёт', 'полёта', 'полётов') */
export function plural(n: number, one: string, few: string, many: string): string {
  const d = Math.abs(n) % 100;
  const u = d % 10;
  if (d > 10 && d < 20) return many;
  if (u === 1) return one;
  if (u >= 2 && u <= 4) return few;
  return many;
}

export function duration(hours: number): string {
  const total = Math.round(hours * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h >= 100) return `${num(h)}\u00a0ч`;
  return [h ? `${h}\u00a0ч` : '', m || !h ? `${m}\u00a0мин` : ''].filter(Boolean).join(' ');
}

export function dateLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

export function todayIso(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);
