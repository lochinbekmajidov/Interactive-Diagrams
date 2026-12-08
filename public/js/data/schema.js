// Определение типов столбцов и построение внутренней модели набора данных
import { pad2 } from '../format.js';

const SAMPLE = 2000;

export function toNum(v) {
  if (v === null || v === undefined || v === '') return NaN;
  if (typeof v === 'number') return v;
  const s = String(v).replace(/[\s ]/g, '').replace(',', '.');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return NaN;
  return Number(s);
}

// Возвращает дату в формате ГГГГ-ММ-ДД или null, если строка не похожа на дату
export function parseDateStr(v) {
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:[T ].*)?$/.exec(s);
  if (m) {
    const mo = +m[2];
    const d = m[3] ? +m[3] : 1;
    return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? m[1] + '-' + pad2(mo) + '-' + pad2(d) : null;
  }
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(s);
  if (m) {
    const d = +m[1];
    const mo = +m[2];
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return m[3] + '-' + pad2(mo) + '-' + pad2(d);
  }
  return null;
}

const isEmpty = (v) => v === null || v === undefined || String(v).trim() === '';

export function inferColumns(rows) {
  const names = [];
  rows.slice(0, 300).forEach((r) => Object.keys(r).forEach((k) => { if (!names.includes(k)) names.push(k); }));
  return names.map((name) => {
    const values = rows.slice(0, SAMPLE).map((r) => r[name]).filter((v) => !isEmpty(v));
    const total = values.length;
    const numbers = values.filter((v) => !Number.isNaN(toNum(v))).length;
    const dates = values.filter((v) => parseDateStr(v)).length;

    let type = 'string';
    if (total && numbers / total >= 0.9) type = 'number';
    else if (total && dates / total >= 0.9) type = 'date';
    return { name, type, role: type === 'number' ? 'measure' : 'dimension' };
  });
}

// Приводит значения к типам столбцов и собирает набор данных
export function buildDataset(meta, rawRows) {
  if (!rawRows.length) throw new Error('Набор данных пуст.');
  const columns = inferColumns(rawRows);
  if (!columns.length) throw new Error('Не найдено ни одного столбца.');
  let missing = 0;
  const rows = rawRows.map((raw) => {
    const row = {};
    for (const c of columns) {
      const v = raw[c.name];
      let out = null;
      if (!isEmpty(v)) {
        if (c.type === 'number') { const n = toNum(v); out = Number.isNaN(n) ? null : n; }
        else if (c.type === 'date') out = parseDateStr(v);
        else out = String(v);
      }
      if (out === null) missing++;
      row[c.name] = out;
    }
    return row;
  });
  for (const c of columns) {
    if (c.type === 'date') {
      const ds = rows.map((r) => r[c.name]).filter(Boolean).sort();
      c.min = ds[0];
      c.max = ds[ds.length - 1];
      c.monthly = ds.every((d) => d.endsWith('-01'));
      c.multiYear = c.min.slice(0, 4) !== c.max.slice(0, 4);
    }
    if (c.type === 'string') c.uniq = [...new Set(rows.map((r) => r[c.name]).filter((v) => v !== null))];
  }
  return {
    id: meta.id || 'user', title: meta.title || 'Набор данных', unit: meta.unit || '',
    defaults: meta.defaults || {}, rows, columns, missing
  };
}
