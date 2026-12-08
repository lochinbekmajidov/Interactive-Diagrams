import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMOS } from '../public/js/data/demo.js';
import { buildDataset } from '../public/js/data/schema.js';
import { generateAIInsights, computeDatasetStats } from '../public/js/bi.js';

const demo = (id) => {
  const d = DEMOS.find((x) => x.id === id);
  return buildDataset(d, d.generate());
};

test('computeDatasetStats: возвращает корректные метрики для выборки', () => {
  const ds = demo('sales');
  const rows = ds.rows.slice(0, 30);
  const info = computeDatasetStats(ds, rows, { xColumn: 'Месяц', yColumns: ['Выручка'], seriesBy: 'Регион' });
  assert.equal(info.rowCount, 30);
  assert.ok(info.totalValue > 0);
  assert.ok(info.averageValue > 0);
  assert.ok(info.topCategory.length > 0);
});

test('generateAIInsights: создаёт реальные аналитические рекомендации на основе данных', () => {
  const ds = demo('sales');
  const rows = ds.rows.slice(0, 36);
  const insights = generateAIInsights(ds, rows, { xColumn: 'Месяц', yColumns: ['Выручка'], seriesBy: 'Регион' });
  assert.ok(insights.length >= 3);
  assert.ok(insights.some((item) => item.title.includes('Trend') || item.title.includes('Top') || item.title.includes('Recommended')));
  assert.ok(insights.every((item) => item.detail && item.recommendation));
});
