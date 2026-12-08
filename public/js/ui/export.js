// Экспорт изображения диаграммы и отфильтрованных данных
export function exportPNG(canvas, background, name = 'chart') {
  // на прозрачный Canvas подкладываем фон, чтобы изображение читалось в любых документах
  const tmp = document.createElement('canvas');
  tmp.width = canvas.width;
  tmp.height = canvas.height;
  const ctx = tmp.getContext('2d');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, tmp.width, tmp.height);
  ctx.drawImage(canvas, 0, 0);
  download(tmp.toDataURL('image/png'), name + '.png');
}

export function exportCSV(rows, columns, name = 'data') {
  const quote = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const head = columns.map((c) => quote(c.name)).join(',');
  const body = rows.map((r) => columns.map((c) => quote(r[c.name])).join(','));
  // метка порядка байтов нужна, чтобы Excel правильно прочитал кириллицу
  const blob = new Blob(['﻿' + [head, ...body].join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  download(url, name + '.csv');
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function download(href, filename) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function safeName(title) {
  return String(title).replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') || 'data';
}
