export const panelUrl = 'https://panel.white-gloss.de/';

export function destination(value) {
  try {
    const url = new URL(value);
    if (url.username || url.password) return 'block';
    if (url.origin === new URL(panelUrl).origin) return 'panel';
    return ['https:', 'tel:', 'mailto:'].includes(url.protocol) ? 'external' : 'block';
  } catch {
    return 'block';
  }
}
