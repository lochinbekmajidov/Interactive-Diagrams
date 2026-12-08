// Разбор файлов CSV и JSON

function detectDelimiter(text) {
  const first = text.split(/\r?\n/, 1)[0] || '';
  return [',', ';', '\t']
    .map((d) => [d, first.split(d).length])
    .sort((a, b) => b[1] - a[1])[0][0];
}

export function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const delimiter = detectDelimiter(text);
  const rows = [];
  let row = [];
  let value = '';
  let inQuotes = false;

  const endRow = () => {
    row.push(value);
    value = '';
    if (row.some((cell) => cell !== '')) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { value += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else value += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(value);
      value = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else {
      value += ch;
    }
  }
  if (value !== '' || row.length) endRow();

  if (rows.length < 2) {
    throw new Error('В файле нет строк с данными. Нужна строка заголовков и хотя бы одна строка значений.');
  }
  const header = rows[0].map((h, i) => h.trim() || 'Столбец ' + (i + 1));
  return rows.slice(1).map((cells) =>
    Object.fromEntries(header.map((name, idx) => [name, cells[idx] ?? '']))
  );
}

export function parseJSON(text) {
  let data;
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch (e) {
    throw new Error('Не удалось прочитать JSON: ' + e.message + '. Проверьте запятые и кавычки.');
  }
  if (!Array.isArray(data)) {
    if (data && Array.isArray(data.rows)) data = data.rows;
    else if (data && Array.isArray(data.data)) data = data.data;
    else throw new Error('Ожидается массив объектов, например [{"месяц":"2025-01","сумма":10}].');
  }
  if (!data.length) throw new Error('Массив пуст: в файле нет записей.');
  return data.map((r) => {
    if (r === null || typeof r !== 'object' || Array.isArray(r)) {
      throw new Error('Каждая запись должна быть объектом вида {"поле": значение}.');
    }
    return Object.fromEntries(
      Object.entries(r).map(([k, v]) => [k, v !== null && typeof v === 'object' ? JSON.stringify(v) : v])
    );
  });
}

export function parseText(text, fileName = '') {
  const looksLikeJson = /\.json$/i.test(fileName) || /^[\s﻿]*[[{]/.test(text);
  return looksLikeJson ? parseJSON(text) : parseCSV(text);
}
