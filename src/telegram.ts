// SDK берём из npm, а не с telegram.org: приложение открывается, даже если этот домен недоступен.
import sdk from '@twa-dev/sdk';

// Пакет собран в CommonJS, и сборщик может обернуть его в ещё один default.
export const tg = (sdk as unknown as { default?: typeof sdk }).default ?? sdk;
export const inTelegram = Boolean(tg.initData);
const since = (v: string) => inTelegram && tg.isVersionAtLeast(v);

export function initTelegram() {
  if (!inTelegram) return;
  tg.ready();
  tg.expand();
  if (since('6.1')) {
    tg.setHeaderColor('#070b14');
    tg.setBackgroundColor('#070b14');
  }
  // Иначе вращение планеты вниз сворачивает приложение.
  if (since('7.7')) tg.disableVerticalSwipes();
}

export const haptic = {
  tap: () => since('6.1') && tg.HapticFeedback.selectionChanged(),
  success: () => since('6.1') && tg.HapticFeedback.notificationOccurred('success'),
  error: () => since('6.1') && tg.HapticFeedback.notificationOccurred('error'),
};

let backHandler: (() => void) | null = null;
export function setBack(handler: (() => void) | null) {
  if (!since('6.1')) return;
  if (backHandler) tg.BackButton.offClick(backHandler);
  backHandler = handler;
  if (handler) {
    tg.BackButton.onClick(handler);
    tg.BackButton.show();
  } else tg.BackButton.hide();
}

export const confirmDialog = (text: string): Promise<boolean> =>
  since('6.2')
    ? new Promise((resolve) => tg.showConfirm(text, (ok) => resolve(Boolean(ok))))
    : Promise.resolve(window.confirm(text));

export const hasCloud = () => since('6.9');
