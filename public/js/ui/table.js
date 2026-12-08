// Таблица исходных данных: сортировка, поиск, постраничный вывод
import { nf, esc, fmtDate } from '../format.js';

const PAGE_SIZE = 15;
const view = { dataset: null, rows: [], sortCol: null, dir: 1, query: '', page: 0 };
let els = null;

export function initTable(elements) {
  els = elements;
  els.search.addEventListener('input', () => { view.query = els.search.value; view.page = 0; draw(); });
  els.prev.addEventListener('click', () => { view.page = Math.max(0, view.page - 1); draw(); });
  els.next.addEventListener('click', () => { view.page++; draw(); });
}

export function setTableData(dataset, rows, resetPage) {
  if (view.dataset !== dataset) { view.sortCol = null; view.query = ''; els.search.value = ''; }
  view.dataset = dataset;
  view.rows = rows;
  if (resetPage) view.page = 0;
  draw();
}

function visibleRows() {
  let rows = view.rows;
  const cols = view.dataset.columns;
  if (view.query) {
    const q = view.query.toLowerCase();
    rows = rows.filter((r) => cols.some((c) => r[c.name] !== null && String(r[c.name]).toLowerCase().includes(q)));
  }
  if (view.sortCol) {
    const c = view.sortCol;
    const d = view.dir;
    rows = [...rows].sort((a, b) => {
      const x = a[c], y = b[c];
      if (x === y) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      return (x < y ? -1 : 1) * d;
    });
  }
  return rows;
}

function cellText(c, v) {
  if (v === null) return '—';
  if (c.type === 'number') return nf.format(v);
  if (c.type === 'date') return fmtDate(v);
  return v;
}

function draw() {
  const ds = view.dataset;
  if (!ds) return;
  const cols = ds.columns;
  const rows = visibleRows();
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  if (view.page >= pages) view.page = pages - 1;
  const slice = rows.slice(view.page * PAGE_SIZE, (view.page + 1) * PAGE_SIZE);

  const head = cols.map((c) => {
    const sort = view.sortCol === c.name ? (view.dir === 1 ? 'ascending' : 'descending') : 'none';
    const arrow = sort === 'ascending' ? '↑' : sort === 'descending' ? '↓' : '';
    return `<th scope="col" class="${c.type === 'number' ? 'num' : ''}" aria-sort="${sort}">` +
      `<button type="button" data-col="${esc(c.name)}">${esc(c.name)}<span aria-hidden="true">${arrow}</span></button></th>`;
  }).join('');
  const body = slice.map((r) => '<tr>' + cols.map((c) =>
    `<td class="${c.type === 'number' ? 'num' : ''}">${esc(cellText(c, r[c.name]))}</td>`).join('') + '</tr>').join('');

  els.table.innerHTML = `<caption class="sr-only">Исходные данные: ${esc(ds.title)}</caption><thead><tr>${head}</tr></thead><tbody>${body}</tbody>`;
  els.table.querySelectorAll('th button').forEach((b) => b.addEventListener('click', () => {
    const col = b.dataset.col;
    if (view.sortCol === col) view.dir = -view.dir; else { view.sortCol = col; view.dir = 1; }
    draw();
  }));
  els.info.textContent = rows.length
    ? `Строки ${view.page * PAGE_SIZE + 1}–${Math.min(rows.length, (view.page + 1) * PAGE_SIZE)} из ${nf.format(rows.length)}`
    : 'Ничего не найдено';
  els.prev.disabled = view.page === 0;
  els.next.disabled = view.page >= pages - 1;
}
