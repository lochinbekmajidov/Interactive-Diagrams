// Единое хранилище состояния приложения
import { normalize } from './model.js';

const listeners = new Set();

const state = {
  dataset: null,
  chartType: 'line',
  xColumn: null,
  yColumns: [],
  seriesBy: '',
  aggregation: 'sum',
  sortBy: 'x',
  stacked: false,
  filters: { from: '', to: '', off: {} },
  hiddenSeries: [],
  theme: null
};

export function getState() {
  return state;
}

export function setState(patch) {
  Object.assign(state, normalize({ ...state, ...patch }));
  listeners.forEach((fn) => fn(state));
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
