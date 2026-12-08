// Фильтрация и агрегирование данных (чистые функции, без обращения к DOM)
import { fmtKey } from '../format.js';

export const AGG = {
  sum: (a) => a.reduce((s, v) => s + v, 0),
  avg: (a) => a.reduce((s, v) => s + v, 0) / a.length,
  median: (a) => {
    const s = [...a].sort((x, y) => x - y);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  },
  min: (a) => a.reduce((m, v) => (v < m ? v : m), Infinity),
  max: (a) => a.reduce((m, v) => (v > m ? v : m), -Infinity),
  count: (a) => a.length
};

export const AGG_NAMES = {
  sum: 'Сумма', avg: 'Среднее', median: 'Медиана', min: 'Минимум', max: 'Максимум', count: 'Количество записей'
};

const MAX_SERIES = 12;

export function applyFilters(rows, dataset, filters) {
  const dateCol = dataset.columns.find((c) => c.type === 'date');
  return rows.filter((r) => {
    if (dateCol && (filters.from || filters.to)) {
      const v = r[dateCol.name];
      if (!v) return false;
      if (filters.from && v < filters.from) return false;
      if (filters.to && v > filters.to) return false;
    }
    return Object.entries(filters.off).every(([col, off]) => !off.includes(r[col]));
  });
}

// Группирует строки по значению оси X и считает показатели для каждой серии
export function aggregate(rows, dataset, o) {
  const xCol = dataset.columns.find((c) => c.name === o.x);
  const ordered = xCol && (xCol.type === 'date' || xCol.type === 'number');
  const useCount = o.agg === 'count';
  const groups = new Map();

  let names;
  if (o.seriesBy) {
    names = [...new Set(rows.map((r) => r[o.seriesBy]).filter((v) => v !== null))];
  } else {
    names = useCount ? ['Количество записей'] : o.ys.slice();
  }
  const overflow = names.length > MAX_SERIES;
  if (overflow) names = names.slice(0, MAX_SERIES - 1).concat('Другое');

  for (const r of rows) {
    const key = r[o.x];
    if (key === null || key === undefined) continue;
    if (!groups.has(key)) groups.set(key, new Map());
    const g = groups.get(key);
    const push = (name, v) => { if (!g.has(name)) g.set(name, []); g.get(name).push(v); };

    if (o.seriesBy) {
      let name = r[o.seriesBy];
      if (name === null) continue;
      if (overflow && !names.includes(name)) name = 'Другое';
      const v = useCount ? 1 : r[o.ys[0]];
      if (v !== null && v !== undefined) push(name, v);
    } else if (useCount) {
      push(names[0], 1);
    } else {
      for (const y of o.ys) if (r[y] !== null && r[y] !== undefined) push(y, r[y]);
    }
  }

  let keys = [...groups.keys()];
  if (ordered) keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const fn = AGG[o.agg] || AGG.sum;
  const series = names.map((name) => ({
    name,
    data: keys.map((k) => {
      const arr = groups.get(k).get(name);
      return arr && arr.length ? fn(arr) : null;
    })
  }));

  if (o.sort === 'desc' || o.sort === 'asc') {
    const total = keys.map((_, i) => series.reduce((s, ser) => s + (ser.data[i] || 0), 0));
    const idx = keys.map((_, i) => i).sort((a, b) => (o.sort === 'desc' ? total[b] - total[a] : total[a] - total[b]));
    keys = idx.map((i) => keys[i]);
    series.forEach((s) => { s.data = idx.map((i) => s.data[i]); });
  }
  return { keys, labels: keys.map((k) => fmtKey(k, xCol)), series };
}

// Точки для диаграммы рассеяния: числовая ось X и числовые показатели по Y
export function scatterPoints(rows, o) {
  const names = o.seriesBy
    ? [...new Set(rows.map((r) => r[o.seriesBy]).filter((v) => v !== null))].slice(0, MAX_SERIES)
    : o.ys.slice();
  return names.map((name) => {
    const yCol = o.seriesBy ? o.ys[0] : name;
    const points = [];
    for (const r of rows) {
      if (o.seriesBy && r[o.seriesBy] !== name) continue;
      if (typeof r[o.x] === 'number' && typeof r[yCol] === 'number') points.push({ x: r[o.x], y: r[yCol] });
    }
    return { name, points };
  });
}
