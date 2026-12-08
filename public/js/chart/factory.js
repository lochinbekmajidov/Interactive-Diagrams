// Преобразование подготовленных данных в конфигурацию Chart.js и управление диаграммой
import { SERIES, MARKS } from './palette.js';
import { nf, nfCompact } from '../format.js';

const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

let chart = null;

export function themeColors() {
  return { text: cssVar('--muted'), grid: cssVar('--line'), surface: cssVar('--surface'), ink: cssVar('--ink') };
}

function baseOptions(tc, big) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: big ? 0 : 250 },
    color: tc.text,
    plugins: {
      legend: {
        position: 'top', align: 'start',
        labels: { color: tc.ink, usePointStyle: true, boxWidth: 9, boxHeight: 9, padding: 14, font: { size: 12.5 } }
      },
      tooltip: {
        backgroundColor: tc.surface, titleColor: tc.ink, bodyColor: tc.ink, borderColor: tc.grid,
        borderWidth: 1, padding: 10, boxPadding: 4, usePointStyle: true
      }
    }
  };
}

const zoomOptions = (mode) => ({
  zoom: { wheel: { enabled: true, modifierKey: 'ctrl' }, pinch: { enabled: true }, mode },
  pan: { enabled: true, mode }
});

function cartesianConfig(model, s, tc, onToggle) {
  const isBar = s.chartType === 'bar';
  const isArea = s.chartType === 'area';
  const stacked = (isBar || isArea) && s.stacked && model.series.length > 1;
  const dense = model.keys.length > 60;

  const datasets = model.series.map((ser, i) => ({
    label: ser.name,
    data: ser.data,
    hidden: s.hiddenSeries.includes(ser.name),
    backgroundColor: isArea ? SERIES[i % 12] + '99' : SERIES[i % 12],
    borderColor: SERIES[i % 12],
    borderWidth: isBar ? 0 : 2,
    borderRadius: isBar ? 3 : 0,
    maxBarThickness: 46,
    pointStyle: MARKS[i % 12],
    pointRadius: dense ? 0 : 3.5,
    pointHoverRadius: 6,
    fill: isArea ? (stacked ? true : 'origin') : false,
    tension: isBar ? 0 : 0.22,
    spanGaps: true
  }));

  const o = baseOptions(tc, model.keys.length * model.series.length > 4000);
  o.interaction = { mode: 'index', intersect: false };
  o.plugins.legend.onClick = (e, item, legend) => onToggle(legend.chart.data.datasets[item.datasetIndex].label);
  o.plugins.tooltip.callbacks = {
    label: (c) => ' ' + c.dataset.label + ': ' + (c.parsed.y === null ? '—' : nf.format(c.parsed.y))
  };
  o.plugins.zoom = zoomOptions('x');
  o.scales = {
    x: {
      stacked, grid: { display: false }, border: { color: tc.grid },
      ticks: { color: tc.text, maxRotation: 0, autoSkip: true, autoSkipPadding: 14, font: { size: 12 } }
    },
    y: {
      stacked, beginAtZero: isBar || isArea, grid: { color: tc.grid }, border: { display: false },
      ticks: { color: tc.text, callback: (v) => nfCompact.format(v), font: { size: 11.5 } }
    }
  };
  return { type: isBar ? 'bar' : 'line', data: { labels: model.labels, datasets }, options: o };
}

function pieConfig(model, tc) {
  const ser = model.series[0];
  let pairs = model.labels.map((l, i) => [l, ser.data[i] || 0]).filter((p) => p[1] > 0).sort((a, b) => b[1] - a[1]);
  if (pairs.length > 12) {
    const rest = pairs.slice(11).reduce((t, p) => t + p[1], 0);
    pairs = pairs.slice(0, 11).concat([['Другое', rest]]);
  }
  const o = baseOptions(tc, false);
  o.plugins.legend.position = 'right';
  o.plugins.tooltip.callbacks = {
    label: (c) => {
      const total = c.dataset.data.reduce((a, b) => a + b, 0);
      return ' ' + c.label + ': ' + nf.format(c.parsed) + ' (' + nf.format((c.parsed / total) * 100) + '%)';
    }
  };
  return {
    type: 'pie',
    data: {
      labels: pairs.map((p) => p[0]),
      datasets: [{ data: pairs.map((p) => p[1]), backgroundColor: pairs.map((_, i) => SERIES[i % 12]), borderColor: tc.surface, borderWidth: 2 }]
    },
    options: o
  };
}

function scatterConfig(groups, s, tc, onToggle) {
  const total = groups.reduce((n, g) => n + g.points.length, 0);
  const o = baseOptions(tc, total > 4000);
  o.interaction = { mode: 'nearest', intersect: true };
  o.plugins.legend.onClick = (e, item, legend) => onToggle(legend.chart.data.datasets[item.datasetIndex].label);
  o.plugins.tooltip.callbacks = {
    label: (c) => ' ' + c.dataset.label + ': (' + nf.format(c.parsed.x) + '; ' + nf.format(c.parsed.y) + ')'
  };
  o.plugins.zoom = zoomOptions('xy');
  const axis = (title) => ({
    type: 'linear', title: { display: true, text: title, color: tc.text }, grid: { color: tc.grid },
    border: { color: tc.grid }, ticks: { color: tc.text, font: { size: 11.5 } }
  });
  o.scales = { x: axis(s.xColumn), y: axis(s.yColumns.join(', ')) };
  return {
    type: 'scatter',
    data: {
      datasets: groups.map((g, i) => ({
        label: g.name, data: g.points, hidden: s.hiddenSeries.includes(g.name),
        backgroundColor: SERIES[i % 12] + 'cc', borderColor: SERIES[i % 12],
        pointStyle: MARKS[i % 12], pointRadius: total > 3000 ? 2 : 5, pointHoverRadius: 8
      }))
    },
    options: o
  };
}

export function buildConfig(model, s, onToggle) {
  const tc = themeColors();
  if (s.chartType === 'scatter') return scatterConfig(model, s, tc, onToggle);
  if (s.chartType === 'pie') return pieConfig(model, tc);
  return cartesianConfig(model, s, tc, onToggle);
}

// Создаёт диаграмму или обновляет существующую, чтобы не было мерцания
export function renderChart(canvas, config, { resetZoom, hidden }) {
  if (typeof Chart === 'undefined') throw new Error('Библиотека Chart.js не загружена. Проверьте подключение к интернету и обновите страницу.');
  try { if (window.ChartZoom) Chart.register(window.ChartZoom); } catch (e) { /* масштабирование недоступно */ }

  if (chart && chart.config.type === config.type) {
    if (resetZoom && typeof chart.resetZoom === 'function') chart.resetZoom('none');
    chart.data = config.data;
    chart.options = config.options;
    if (config.type !== 'pie') {
      chart.data.datasets.forEach((d, i) => chart.setDatasetVisibility(i, !hidden.includes(d.label)));
    }
    chart.update();
    return chart;
  }
  destroyChart();
  chart = new Chart(canvas, config);
  return chart;
}

export function destroyChart() {
  if (chart) { chart.destroy(); chart = null; }
}

export function getChart() {
  return chart;
}

export function zoomBy(factor) {
  try { if (chart) chart.zoom(factor); } catch (e) { /* без плагина масштабирования */ }
}

export function resetView() {
  try { if (chart) chart.resetZoom(); } catch (e) { /* без плагина масштабирования */ }
}
