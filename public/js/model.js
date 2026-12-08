// Правила согласованности состояния: какие комбинации настроек допустимы
export function defaultsFor(dataset) {
  const cols = dataset.columns;
  const measures = cols.filter((c) => c.role === 'measure');
  const dateCol = cols.find((c) => c.type === 'date');
  const xCol = dateCol || cols.find((c) => c.type === 'string') || cols[0];
  const group = cols.find((c) => c.type === 'string' && c.name !== xCol.name && c.uniq.length >= 2 && c.uniq.length <= 6);
  const y = measures.find((m) => m.name !== xCol.name) || measures[0];

  return {
    chartType: dateCol ? 'line' : 'bar',
    xColumn: xCol.name,
    yColumns: y ? [y.name] : [],
    seriesBy: group ? group.name : '',
    aggregation: y ? 'sum' : 'count',
    sortBy: 'x',
    stacked: false,
    filters: { from: '', to: '', off: {} },
    hiddenSeries: [],
    ...dataset.defaults
  };
}

export function normalize(s) {
  const ds = s.dataset;
  if (!ds) return s;
  const cols = ds.columns;
  const names = cols.map((c) => c.name);
  const measures = cols.filter((c) => c.role === 'measure').map((c) => c.name);
  const r = { ...s };

  if (!names.includes(r.xColumn)) r.xColumn = names[0];
  if (r.chartType === 'scatter') {
    const xc = cols.find((c) => c.name === r.xColumn);
    if (xc.type !== 'number') r.xColumn = measures.find((m) => !r.yColumns.includes(m)) || measures[0] || r.xColumn;
  }
  r.yColumns = r.yColumns.filter((y) => measures.includes(y));
  if (!r.yColumns.length && measures.length) r.yColumns = [measures.find((m) => m !== r.xColumn) || measures[0]];
  if (r.seriesBy && (!names.includes(r.seriesBy) || r.seriesBy === r.xColumn)) r.seriesBy = '';
  if (r.seriesBy && r.yColumns.length > 1) r.yColumns = r.yColumns.slice(0, 1);
  if (!measures.length) r.aggregation = 'count';
  return r;
}
