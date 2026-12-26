// Telegram и GitHub Pages кешируют страницу, поэтому после публикации может открыться старая версия.
// Сверяем имя своего скрипта со свежим index.html и при отличии открываем новую версию.
const SCRIPT = /assets\/index-[\w-]+\.js/;

export async function updateIfStale(canReload: () => boolean) {
  const current = [...document.scripts].map((s) => s.src.match(SCRIPT)?.[0]).find(Boolean);
  if (!current) return; // режим разработки
  try {
    const res = await fetch(`${location.pathname}?check=${Date.now()}`, { cache: 'no-store' });
    const latest = res.ok ? (await res.text()).match(SCRIPT)?.[0] : undefined;
    if (!latest || latest === current || !canReload()) return;
    const version = latest.replace(/^assets\/index-|\.js$/g, '');
    const url = new URL(location.href);
    // Эту версию уже пробовали открыть: не перезагружаемся по кругу.
    if (url.searchParams.get('v') === version) return;
    url.searchParams.set('v', version);
    // Часть адреса после # с данными Telegram сохраняется.
    location.replace(url.href);
  } catch {
    // Нет сети: остаёмся на текущей версии.
  }
}
