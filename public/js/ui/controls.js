// Панель настроек диаграммы: тип, оси, серии, агрегирование
import { getState, setState } from '../state.js';
import { esc } from '../format.js';
import { AGG_NAMES } from '../data/transform.js';

const $ = (id) => document.getElementById(id);

export const TYPES = [
  ['bar', 'Столбцы', '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="12" width="4" height="9" rx="1"/><rect x="10" y="6" width="4" height="15" rx="1"/><rect x="17" y="9" width="4" height="12" rx="1"/></svg>'],
  ['line', 'Линия', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l5-6 4 3 8-9"/></svg>'],
  ['area', 'Области', '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 20V13l5-5 4 3 8-6v15z" opacity=".85"/></svg>'],
  ['pie', 'Круг', '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M14 2.2A9 9 0 0 1 21.8 10H14z" opacity=".55"/></svg>'],
  ['scatter', 'Точки', '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="6" cy="16" r="2"/><circle cx="11" cy="9" r="2"/><circle cx="16" cy="14" r="2"/><circle cx="19" cy="6" r="2"/></svg>']
];

export const TYPE_NAMES = { bar: 'Столбчатая', line: 'Линейная', area: 'С областями', pie: 'Круговая', scatter: 'Точечная' };

export function initControls() {
  $('agg').innerHTML = Object.entries(AGG_NAMES).map(([v, n]) => `<option value="${v}">${n}</option>`).join('');

  const types = $('types');
  types.innerHTML = '';
  TYPES.forEach(([id, label, svg]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.type = id;
    b.innerHTML = svg + '<span>' + label + '</span>';
    b.addEventListener('click', () => setState({ chartType: id }));
    types.appendChild(b);
  });

  $('xCol').addEventListener('change', (e) => setState({ xColumn: e.target.value }));
  $('seriesBy').addEventListener('change', (e) => {
    const s = getState();
    setState({ seriesBy: e.target.value, yColumns: e.target.value ? s.yColumns.slice(0, 1) : s.yColumns, hiddenSeries: [] });
  });
  $('agg').addEventListener('change', (e) => setState({ aggregation: e.target.value }));
  $('sortBy').addEventListener('change', (e) => setState({ sortBy: e.target.value }));
  $('stacked').addEventListener('change', (e) => setState({ stacked: e.target.checked }));
}

// Наполнение списков столбцами нового набора данных
export function populateControls(dataset) {
  const cols = dataset.columns;
  $('yChecks').innerHTML = '';
  const measures = cols.filter((c) => c.role === 'measure');
  measures.forEach((c, i) => {
    const label = document.createElement('label');
    label.className = 'check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = c.name;
    input.id = 'y_' + i;
    input.addEventListener('change', () => {
      const on = [...$('yChecks').querySelectorAll('input:checked')].map((x) => x.value);
      const s = getState();
      setState({ yColumns: on.length ? on : [c.name], seriesBy: on.length > 1 ? '' : s.seriesBy });
    });
    label.append(input, document.createTextNode(' ' + c.name));
    $('yChecks').appendChild(label);
  });
  if (!measures.length) {
    $('yChecks').innerHTML = '<span class="hint flat">В таблице нет числовых столбцов, доступен только подсчёт записей.</span>';
  }
  $('seriesBy').innerHTML = '<option value="">Без разбивки</option>' +
    cols.filter((c) => c.type === 'string').map((c) => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
}

export function syncControls(s) {
  const cols = s.dataset.columns;
  document.querySelectorAll('#types button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.type === s.chartType)));

  const xs = s.chartType === 'scatter' ? cols.filter((c) => c.type === 'number') : cols;
  $('xCol').innerHTML = xs.map((c) => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
  $('xCol').value = s.xColumn;

  $('yChecks').querySelectorAll('input').forEach((i) => { i.checked = s.yColumns.includes(i.value); });
  $('seriesBy').value = s.seriesBy;
  [...$('seriesBy').options].forEach((o) => { o.disabled = o.value !== '' && o.value === s.xColumn; });
  $('seriesBy').disabled = s.chartType === 'pie';
  $('agg').value = s.aggregation;
  $('agg').disabled = s.chartType === 'scatter';
  $('sortBy').value = s.sortBy;
  $('sortBy').disabled = s.chartType === 'scatter';

  const canStack = s.chartType === 'bar' || s.chartType === 'area';
  $('stackWrap').hidden = !canStack;
  $('stacked').checked = s.stacked;
  ['zIn', 'zOut', 'zReset'].forEach((id) => { $(id).disabled = s.chartType === 'pie'; });
}
