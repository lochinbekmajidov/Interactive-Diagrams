import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, parseJSON } from '../public/js/data/parser.js';
import { buildDataset, parseDateStr, toNum } from '../public/js/data/schema.js';
import { applyFilters, aggregate, scatterPoints } from '../public/js/data/transform.js';
import { DEMOS } from '../public/js/data/demo.js';
import { normalize } from '../public/js/model.js';

const demo = (id) => {
  const d = DEMOS.find((x) => x.id === id);
  return buildDataset(d, d.generate());
};

test('parseCSV: разделитель «;», кавычки и запятая как десятичный знак', () => {
  const rows = parseCSV('﻿месяц;регион;сумма\n2025-01-01;"Се;вер";1 234,5\n2025-02-01;Юг;10\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[0]['регион'], 'Се;вер');
  const ds = buildDataset({}, rows);
  assert.deepEqual(ds.columns.map((c) => c.type), ['date', 'string', 'number']);
  assert.equal(ds.rows[0]['сумма'], 1234.5);
});

test('parseCSV: переводы строк CRLF и экранированные кавычки', () => {
  const rows = parseCSV('a,b\r\n1,"x ""q"" y"\r\n2,z\r\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].b, 'x "q" y');
});

test('parseCSV и parseJSON сообщают понятную ошибку', () => {
  assert.throws(() => parseCSV('a,b\n'), /нет строк с данными/);
  assert.throws(() => parseJSON('{"x":1}'), /массив объектов/);
  assert.throws(() => parseJSON('[1,2]'), /объектом/);
  assert.throws(() => parseJSON('[{'), /Не удалось прочитать JSON/);
});

test('parseDateStr и toNum', () => {
  assert.equal(parseDateStr('05.03.2025'), '2025-03-05');
  assert.equal(parseDateStr('2025-13-01'), null);
  assert.equal(parseDateStr('Pro 1'), null);
  assert.equal(toNum('1 000,5'), 1000.5);
  assert.ok(Number.isNaN(toNum('abc')));
});

test('aggregate: сумма по месяцам с разбивкой на серии', () => {
  const ds = demo('sales');
  assert.equal(ds.rows.length, 144);
  const m = aggregate(ds.rows, ds, { x: 'Месяц', ys: ['Выручка'], agg: 'sum', seriesBy: 'Регион', sort: 'x' });
  assert.equal(m.keys.length, 12);
  assert.equal(m.series.length, 4);
  assert.deepEqual(m.labels.slice(0, 2), ['янв. 2025', 'февр. 2025']);
});

test('aggregate: количество записей и сортировка по убыванию', () => {
  const ds = demo('sales');
  const c = aggregate(ds.rows, ds, { x: 'Регион', ys: [], agg: 'count', seriesBy: '', sort: 'x' });
  assert.equal(c.series[0].data[0], 36);
  const s = aggregate(ds.rows, ds, { x: 'Регион', ys: ['Выручка'], agg: 'sum', seriesBy: '', sort: 'desc' });
  assert.ok(s.series[0].data[0] >= s.series[0].data[1]);
});

test('applyFilters: период и исключённые категории', () => {
  const ds = demo('sales');
  const rows = applyFilters(ds.rows, ds, { from: '2025-06-01', to: '2025-08-01', off: { 'Регион': ['Юг'] } });
  assert.equal(rows.length, 3 * 3 * 3);
});

test('scatterPoints: четыре группы по 24 точки', () => {
  const ds = demo('students');
  const g = scatterPoints(ds.rows, { x: 'Часов самоподготовки в неделю', ys: ['Средний балл'], seriesBy: 'Группа' });
  assert.equal(g.length, 4);
  assert.equal(g[0].points.length, 24);
});

test('normalize: для точечной диаграммы ось X становится числовой', () => {
  const ds = demo('sales');
  const s = normalize({ dataset: ds, chartType: 'scatter', xColumn: 'Регион', yColumns: ['Выручка'], seriesBy: '' });
  assert.equal(ds.columns.find((c) => c.name === s.xColumn).type, 'number');
});

test('производительность: агрегирование 20 000 записей быстрее 500 мс', () => {
  const ds = demo('sensor');
  const t = performance.now();
  const m = aggregate(ds.rows, ds, { x: 'Отсчёт', ys: ['Температура'], agg: 'avg', seriesBy: 'Датчик', sort: 'x' });
  assert.equal(ds.rows.length, 20000);
  assert.equal(m.keys.length, 10000);
  assert.ok(performance.now() - t < 500);
});
