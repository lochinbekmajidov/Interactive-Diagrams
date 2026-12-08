// Демонстрационные наборы данных. Генерируются детерминированно (одинаковый результат при каждом запуске).
// Используются сервером (npm run seed) и как запасной вариант, если сервер недоступен.
import { pad2 } from '../format.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function salesRows() {
  const r = rng(11);
  const regions = { 'Север': 1.0, 'Юг': 1.25, 'Запад': 0.8, 'Восток': 0.95 };
  const cats = { 'Электроника': 1.6, 'Одежда': 1.0, 'Продукты': 1.3 };
  const out = [];
  for (let m = 0; m < 12; m++) {
    for (const region in regions) {
      for (const cat in cats) {
        const season = 1 + 0.28 * Math.sin(((m - 2) / 12) * 2 * Math.PI)
          + (cat === 'Электроника' && m >= 10 ? 0.45 : 0) + m * 0.015;
        const amount = Math.round(120 * regions[region] * cats[cat] * season * (0.9 + r() * 0.2));
        out.push({
          'Месяц': '2025-' + pad2(m + 1) + '-01', 'Регион': region, 'Категория': cat,
          'Выручка': amount, 'Заказы': Math.round(amount / (2.2 + r()))
        });
      }
    }
  }
  return out;
}

function trafficRows() {
  const r = rng(5);
  const base = { 'Поиск': 900, 'Соцсети': 450, 'Прямые заходы': 380 };
  const rate = { 'Поиск': 0.032, 'Соцсети': 0.018, 'Прямые заходы': 0.045 };
  const out = [];
  const start = Date.UTC(2025, 8, 1);
  for (let d = 0; d < 120; d++) {
    const date = new Date(start + d * 86400000);
    const weekday = date.getUTCDay();
    const k = weekday === 0 || weekday === 6 ? 0.72 : 1;
    for (const src in base) {
      const visits = Math.round(base[src] * k * (1 + d * 0.004) * (0.85 + r() * 0.3));
      out.push({
        'Дата': date.toISOString().slice(0, 10), 'Источник': src, 'Визиты': visits,
        'Целевые действия': Math.round(visits * rate[src] * (0.8 + r() * 0.4))
      });
    }
  }
  return out;
}

function studentsRows() {
  const r = rng(21);
  const groups = ['ИС-21', 'ИС-22', 'ПМ-21', 'ПМ-22'];
  const out = [];
  for (let i = 0; i < 96; i++) {
    const group = groups[i % 4];
    const hours = Math.round((4 + r() * 22) * 10) / 10;
    const score = Math.max(35, Math.min(100, Math.round(42 + hours * 1.9 + (r() - 0.5) * 22 + (group.startsWith('ПМ') ? 3 : 0))));
    out.push({
      'Студент': 'Студент ' + (i + 1), 'Группа': group,
      'Часов самоподготовки в неделю': hours, 'Средний балл': score,
      'Посещаемость, %': Math.max(40, Math.min(100, Math.round(55 + hours * 1.4 + (r() - 0.5) * 20)))
    });
  }
  return out;
}

function sensorRows() {
  const r = rng(77);
  const out = [];
  for (let i = 0; i < 10000; i++) {
    out.push({ 'Отсчёт': i, 'Датчик': 'Т-1', 'Температура': Math.round((21 + 3.2 * Math.sin(i / 700) + 0.8 * Math.sin(i / 53) + (r() - 0.5) * 0.9) * 100) / 100 });
    out.push({ 'Отсчёт': i, 'Датчик': 'Т-2', 'Температура': Math.round((24 + 2.4 * Math.cos(i / 900) + 0.6 * Math.sin(i / 71) + (r() - 0.5) * 0.9) * 100) / 100 });
  }
  return out;
}

export const DEMOS = [
  { id: 'sales', title: 'Продажи по регионам, 2025', unit: 'тыс. ед.', generate: salesRows,
    defaults: { chartType: 'line', xColumn: 'Месяц', yColumns: ['Выручка'], seriesBy: 'Регион' } },
  { id: 'traffic', title: 'Посещаемость сайта, осень 2025', unit: '', generate: trafficRows,
    defaults: { chartType: 'area', xColumn: 'Дата', yColumns: ['Визиты'], seriesBy: 'Источник', stacked: true } },
  { id: 'students', title: 'Успеваемость студентов', unit: '', generate: studentsRows,
    defaults: { chartType: 'scatter', xColumn: 'Часов самоподготовки в неделю', yColumns: ['Средний балл'], seriesBy: 'Группа' } },
  { id: 'sensor', title: 'Датчики температуры, 20 000 записей', unit: '°C', generate: sensorRows,
    defaults: { chartType: 'line', xColumn: 'Отсчёт', yColumns: ['Температура'], seriesBy: 'Датчик', aggregation: 'avg' } }
];
