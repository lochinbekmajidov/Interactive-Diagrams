export function computeDatasetStats(dataset, rows, state = {}) {
  if (!dataset || !rows.length) {
    return {
      rowCount: 0,
      totalValue: 0,
      averageValue: 0,
      metricName: '—',
      topCategory: '—',
      anomalyCount: 0,
      trendDirection: 'stable',
      trendValue: 0
    };
  }

  const numericCols = dataset.columns.filter((c) => c.role === 'measure').map((c) => c.name);
  const metricName = numericCols[0] || state.yColumns?.[0] || 'value';
  const rawValues = rows.map((row) => Number(row[metricName])).filter((v) => Number.isFinite(v));
  const values = rawValues.length ? rawValues : [];

  let totalValue = 0;
  let averageValue = 0;

  if (values.length) {
    totalValue = values.reduce((sum, value) => sum + value, 0);
    averageValue = totalValue / values.length;
  }

  const groupField = state.seriesBy || state.xColumn || dataset.columns.find((c) => c.type === 'string')?.name || '';
  const bucketTotals = new Map();

  for (const row of rows) {
    const key = groupField && row[groupField] !== undefined ? String(row[groupField]) : 'general';
    const val = Number(row[metricName]);
    if (Number.isFinite(val)) {
      bucketTotals.set(key, (bucketTotals.get(key) || 0) + val);
    }
  }

  let topCategory = '—';
  let topTotal = 0;
  for (const [key, value] of bucketTotals.entries()) {
    if (value > topTotal) {
      topTotal = value;
      topCategory = key;
    }
  }

  let anomalyCount = 0;
  if (values.length > 2) {
    const mean = averageValue;
    const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
    const stdDev = Math.sqrt(variance);
    anomalyCount = values.filter((value) => Math.abs(value - mean) > stdDev * 2).length;
  }

  let trendDirection = 'stable';
  let trendValue = 0;

  const xKey = state.xColumn || dataset.columns[0]?.name;
  const xValues = rows
    .map((row) => ({ label: row[xKey], value: Number(row[metricName]) }))
    .filter((item) => item.label !== undefined && Number.isFinite(item.value));

  if (xValues.length > 1) {
    const first = xValues[0].value;
    const last = xValues[xValues.length - 1].value;
    const change = ((last - first) / (Math.abs(first) || 1)) * 100;
    trendValue = change;
    trendDirection = change > 5 ? 'up' : change < -5 ? 'down' : 'stable';
  }

  return {
    rowCount: rows.length,
    totalValue,
    averageValue,
    metricName,
    topCategory,
    anomalyCount,
    trendDirection,
    trendValue
  };
}

export function generateAIInsights(dataset, rows, state = {}) {
  if (!dataset || !rows.length) {
    return [
      {
        title: 'No data available',
        severity: 'info',
        detail: 'Upload a dataset or select a sample to generate analytics insights.',
        recommendation: 'Add data to unlock automatic analysis.'
      }
    ];
  }

  const stats = computeDatasetStats(dataset, rows, state);
  const metricLabel = stats.metricName;
  const anomalies = stats.anomalyCount;
  const trendText = stats.trendDirection === 'up'
    ? 'is trending upward'
    : stats.trendDirection === 'down'
      ? 'is trending downward'
      : 'is stable';

  const detailGrowth = Math.abs(stats.trendValue) >= 1
    ? `The selected metric changed by ${Math.abs(stats.trendValue).toFixed(1)}% across the filtered range.`
    : 'The selected metric remains relatively flat across the current range.';

  const insights = [
    {
      title: 'Trend signal',
      severity: stats.trendDirection === 'up' ? 'positive' : stats.trendDirection === 'down' ? 'warning' : 'info',
      detail: `${metricLabel} ${trendText}. ${detailGrowth}`,
      recommendation: stats.trendDirection === 'up'
        ? 'Scale successful segments and review what is driving the improvement.'
        : stats.trendDirection === 'down'
          ? 'Investigate recent drops and test the most recent operating assumptions.'
          : 'Keep the current process and compare the next period against this baseline.'
    },
    {
      title: 'Top performing segment',
      severity: 'positive',
      detail: stats.topCategory !== '—'
        ? `${stats.topCategory} is the strongest contributor in the current filtered data.`
        : 'There is no dominant segment in the current view.',
      recommendation: stats.topCategory !== '—'
        ? `Review the drivers behind ${stats.topCategory} and consider applying the same pattern elsewhere.`
        : 'Try changing filters to isolate the strongest operating segment.'
    }
  ];

  if (anomalies > 0) {
    insights.push({
      title: 'Anomaly detection',
      severity: 'warning',
      detail: `${anomalies} values deviate significantly from the dataset average and may need review.`,
      recommendation: 'Validate these outliers before using them in strategic decisions.'
    });
  }

  insights.push({
    title: 'Recommended action',
    severity: 'advice',
    detail: `Current filtered view contains ${stats.rowCount} records with an average of ${stats.averageValue.toLocaleString(undefined, { maximumFractionDigits: 2 })} for ${metricLabel}.`,
    recommendation: 'Use this view as a baseline for quarterly review and compare it against a prior period.'
  });

  return insights;
}

export function buildReportSummary(dataset, rows, state = {}) {
  const stats = computeDatasetStats(dataset, rows, state);
  const lines = [
    `Dataset: ${dataset?.title || 'Unnamed dataset'}`,
    `Records: ${rows.length}`,
    `Metric: ${stats.metricName}`,
    `Total: ${stats.totalValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
    `Average: ${stats.averageValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
    `Top category: ${stats.topCategory}`,
    `Anomalies: ${stats.anomalyCount}`,
    `Trend: ${stats.trendDirection}`
  ];
  return lines.join('\n');
}
