// Форматирование чисел, дат и безопасный вывод текста

export const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
export const nfCompact = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 });

export const pad2 = (n) => String(n).padStart(2, '0');

const HTML_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Экранирование значений из пользовательских файлов перед выводом в разметку
export function esc(value) {
  return String(value).replace(/[&<>"']/g, (ch) => HTML_ESC[ch]);
}

// Подпись категории оси X: даты форматируются по-русски, числа с разделителем разрядов
export function fmtKey(key, col) {
  if (col && col.type === 'date') {
    const d = new Date(key + 'T00:00:00Z');
    const opts = col.monthly
      ? { month: 'short', year: 'numeric', timeZone: 'UTC' }
      : col.multiYear
        ? { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' }
        : { day: 'numeric', month: 'short', timeZone: 'UTC' };
    return new Intl.DateTimeFormat('ru-RU', opts).format(d).replace(' г.', '');
  }
  if (typeof key === 'number') return nf.format(key);
  return String(key);
}

// Дата ISO -> ДД.ММ.ГГГГ (для таблицы)
export function fmtDate(iso) {
  return iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4);
}
