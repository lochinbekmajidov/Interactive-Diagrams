// Панель фильтров: период и значения категориальных столбцов
import { getState, setState } from '../state.js';
import { esc } from '../format.js';

const MAX_CHOICES = 12;

export function buildFilters(box, dataset) {
  box.innerHTML = '';
  const dateCol = dataset.columns.find((c) => c.type === 'date');

  if (dateCol) {
    const f = document.createElement('div');
    f.className = 'field';
    f.innerHTML =
      `<span class="lbl">Период: ${esc(dateCol.name)}</span>` +
      `<div class="row2"><input type="date" id="dFrom" aria-label="С даты" min="${dateCol.min}" max="${dateCol.max}">` +
      `<input type="date" id="dTo" aria-label="По дату" min="${dateCol.min}" max="${dateCol.max}"></div>`;
    box.appendChild(f);
    f.querySelector('#dFrom').addEventListener('change', (e) => setFilters({ from: e.target.value }));
    f.querySelector('#dTo').addEventListener('change', (e) => setFilters({ to: e.target.value }));
  }

  dataset.columns
    .filter((c) => c.type === 'string' && c.uniq.length >= 2 && c.uniq.length <= MAX_CHOICES)
    .forEach((col, ci) => {
      const fs = document.createElement('fieldset');
      const lg = document.createElement('legend');
      lg.textContent = col.name;
      fs.appendChild(lg);
      const wrap = document.createElement('div');
      wrap.className = 'checks';
      col.uniq.forEach((value, vi) => {
        const label = document.createElement('label');
        label.className = 'check';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = true;
        input.id = `f_${ci}_${vi}`;
        input.dataset.col = col.name;
        input.dataset.val = value;
        input.addEventListener('change', () => {
          const off = new Set(getState().filters.off[col.name] || []);
          if (input.checked) off.delete(value); else off.add(value);
          setFilters({ off: { ...getState().filters.off, [col.name]: [...off] } });
        });
        label.append(input, document.createTextNode(' ' + value));
        wrap.appendChild(label);
      });
      fs.appendChild(wrap);
      box.appendChild(fs);
    });

  if (!box.children.length) {
    const p = document.createElement('p');
    p.className = 'hint flat';
    p.textContent = 'Для этого набора фильтры не нужны: в нём нет дат и небольших списков категорий.';
    box.appendChild(p);
  }
}

function setFilters(patch) {
  setState({ filters: { ...getState().filters, ...patch } });
}

// Приводит элементы формы в соответствие с состоянием (например, после сброса)
export function syncFilters(box, filters) {
  const from = box.querySelector('#dFrom');
  const to = box.querySelector('#dTo');
  if (from) from.value = filters.from;
  if (to) to.value = filters.to;
  box.querySelectorAll('input[type=checkbox]').forEach((i) => {
    i.checked = !(filters.off[i.dataset.col] || []).includes(i.dataset.val);
  });
}

export function resetFilters() {
  setState({ filters: { from: '', to: '', off: {} } });
}
