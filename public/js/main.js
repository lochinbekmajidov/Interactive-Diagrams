// Точка входа: связывает хранилище состояния, обработку данных, диаграмму и интерфейс
import { getState, setState, subscribe } from './state.js';
import { defaultsFor } from './model.js';
import { buildDataset } from './data/schema.js';
import { parseText } from './data/parser.js';
import { applyFilters, aggregate, scatterPoints, AGG_NAMES } from './data/transform.js';
import { DEMOS } from './data/demo.js';
import { buildConfig, renderChart, destroyChart, getChart, themeColors, zoomBy, resetView } from './chart/factory.js';
import { initControls, populateControls, syncControls, TYPE_NAMES } from './ui/controls.js';
import { buildFilters, syncFilters, resetFilters } from './ui/filters.js';
import { initTable, setTableData } from './ui/table.js';
import { exportPNG, exportCSV, safeName } from './ui/export.js';
import { generateAIInsights, buildReportSummary } from './bi.js';
import { nf, esc } from './format.js';

const $ = (id) => document.getElementById(id);
const MAX_BYTES = 10 * 1024 * 1024;
const catalog = new Map();   // id -> { id, title, load: () => Promise<dataset> }
let serverOnline = false;
let lastKey = '';
let lastRows = [];

const AUTH_KEY = 'ic-bi-user';
const USERS_KEY = 'ic-bi-users';
const SAVED_VIEWS_KEY = 'ic-bi-saved-views';
const ACTIVITY_KEY = 'ic-bi-activity';

function ensureDefaultUsers() {
  const users = JSON.parse(store(USERS_KEY) || 'null');
  if (!users || !Array.isArray(users) || users.length === 0) {
    const seed = [
      { id: 'u-admin', username: 'admin', password: 'admin123', role: 'admin', fullName: 'System Administrator' },
      { id: 'u-analyst', username: 'analyst', password: 'analyst123', role: 'analyst', fullName: 'Business Analyst' },
      { id: 'u-viewer', username: 'viewer', password: 'viewer123', role: 'viewer', fullName: 'Executive Viewer' }
    ];
    store(USERS_KEY, JSON.stringify(seed));
  }
}

function getUsers() {
  ensureDefaultUsers();
  try { return JSON.parse(store(USERS_KEY) || '[]'); } catch { return []; }
}

function saveUsers(users) {
  store(USERS_KEY, JSON.stringify(users));
}

function getCurrentUser() {
  try { return JSON.parse(store(AUTH_KEY) || 'null'); } catch { return null; }
}

function setCurrentUser(user) {
  if (!user) { store(AUTH_KEY, JSON.stringify(null)); return; }
  store(AUTH_KEY, JSON.stringify({ id: user.id, username: user.username, role: user.role, fullName: user.fullName }));
}

function addAuditEntry(action, detail = '') {
  const current = getCurrentUser();
  const entry = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
    user: current?.username || 'guest',
    action,
    detail,
    time: new Date().toISOString()
  };
  const list = JSON.parse(store(ACTIVITY_KEY) || '[]');
  list.unshift(entry);
  store(ACTIVITY_KEY, JSON.stringify(list.slice(0, 20)));
}

function getSavedViews() {
  try { return JSON.parse(store(SAVED_VIEWS_KEY) || '[]'); } catch { return []; }
}

function setSavedViews(views) {
  store(SAVED_VIEWS_KEY, JSON.stringify(views));
}

function renderSavedViews() {
  const container = $('savedViews');
  if (!container) return;
  const views = getSavedViews();
  if (!views.length) {
    container.innerHTML = '<div class="empty-state">Сохранённых видов ещё нет.</div>';
    return;
  }
  container.innerHTML = views.map((view) => `
    <div class="mini-card">
      <strong>${esc(view.name)}</strong>
      <small>${esc(view.chartType || 'chart')} · ${esc(view.datasetTitle || 'dataset')}</small>
      <div class="mini-card-actions">
        <button type="button" data-load-view="${view.id}">Открыть</button>
        <button type="button" data-delete-view="${view.id}" class="danger">Удалить</button>
      </div>
    </div>
  `).join('');

  container.querySelectorAll('[data-load-view]').forEach((button) => {
    button.addEventListener('click', () => {
      const target = views.find((item) => item.id === button.dataset.loadView);
      if (!target) return;
      setState({
        chartType: target.chartType || getState().chartType,
        xColumn: target.xColumn || getState().xColumn,
        yColumns: target.yColumns || getState().yColumns,
        seriesBy: target.seriesBy || '',
        aggregation: target.aggregation || getState().aggregation,
        sortBy: target.sortBy || getState().sortBy,
        stacked: !!target.stacked,
        filters: target.filters || getState().filters,
        hiddenSeries: target.hiddenSeries || []
      });
      note(`Вид «${target.name}» открыт.`, 'ok');
      addAuditEntry('view-restored', target.name);
    });
  });

  container.querySelectorAll('[data-delete-view]').forEach((button) => {
    button.addEventListener('click', () => {
      const next = views.filter((item) => item.id !== button.dataset.deleteView);
      setSavedViews(next);
      renderSavedViews();
      note('Сохранённый вид удалён.', 'ok');
      addAuditEntry('view-deleted', button.dataset.deleteView);
    });
  });
}

function renderAdminUsers() {
  const panel = $('adminPanel');
  const list = $('adminUsers');
  const current = getCurrentUser();
  if (!panel || !list) return;

  if (!current || current.role !== 'admin') {
    panel.hidden = true;
    return;
  }

  panel.hidden = false;
  const users = getUsers();
  list.innerHTML = users.map((user) => `
    <div class="admin-user-row">
      <div>
        <strong>${esc(user.username)}</strong>
        <small>${esc(user.role)}</small>
      </div>
      <select data-role-user="${user.id}">
        <option value="viewer" ${user.role === 'viewer' ? 'selected' : ''}>viewer</option>
        <option value="analyst" ${user.role === 'analyst' ? 'selected' : ''}>analyst</option>
        <option value="admin" ${user.role === 'admin' ? 'selected' : ''}>admin</option>
      </select>
    </div>
  `).join('');

  list.querySelectorAll('select[data-role-user]').forEach((select) => {
    select.addEventListener('change', (event) => {
      const nextUsers = getUsers().map((user) => user.id === event.target.dataset.roleUser ? { ...user, role: event.target.value } : user);
      saveUsers(nextUsers);
      renderAdminUsers();
      renderAuthState();
      addAuditEntry('role-updated', `role=${event.target.value}`);
    });
  });
}

function renderAuthState() {
  const user = getCurrentUser();
  const chip = $('userBtn');
  const profileName = $('profileName');
  const profileRole = $('profileRole');
  const avatar = $('profileAvatar');
  const modal = $('authModal');
  const logoutBtn = $('logoutBtn');

  const displayName = user?.fullName || user?.username || 'Гость';
  const role = user?.role || 'guest';

  if (chip) chip.textContent = displayName;
  if (profileName) profileName.textContent = displayName;
  if (profileRole) profileRole.textContent = role;
  if (avatar) avatar.textContent = (displayName || 'U').charAt(0).toUpperCase();
  if (logoutBtn) logoutBtn.hidden = !user;
  if (modal) modal.setAttribute('aria-hidden', String(!user));
  if (modal) modal.style.display = user ? 'none' : 'flex';

  renderAdminUsers();
}

function openAuth() {
  const modal = $('authModal');
  if (modal) {
    modal.style.display = 'flex';
    modal.setAttribute('aria-hidden', 'false');
  }
}

function closeAuth() {
  const modal = $('authModal');
  if (modal) {
    modal.style.display = 'none';
    modal.setAttribute('aria-hidden', 'true');
  }
}

function submitAuth(event, mode) {
  event.preventDefault();
  const username = $('authUser').value.trim();
  const password = $('authPassword').value.trim();

  if (!username || !password) {
    note('Введите имя пользователя и пароль.', 'err');
    return;
  }

  const users = getUsers();
  const existing = users.find((u) => u.username.toLowerCase() === username.toLowerCase());

  if (mode === 'register') {
    if (existing) {
      note('Пользователь с таким именем уже существует.', 'err');
      return;
    }
    const user = { id: `u-${Date.now()}`, username, password, role: 'viewer', fullName: username };
    users.push(user);
    saveUsers(users);
    setCurrentUser(user);
    note('Регистрация успешна. Доступ открыт в режиме просмотра.', 'ok');
    addAuditEntry('register', username);
  } else {
    const candidate = users.find((u) => u.username.toLowerCase() === username.toLowerCase() && u.password === password);
    if (!candidate) {
      note('Неверные данные входа. Используйте admin / admin123, analyst / analyst123 или viewer / viewer123.', 'err');
      return;
    }
    setCurrentUser(candidate);
    note(`Добро пожаловать, ${candidate.fullName}.`, 'ok');
    addAuditEntry('login', candidate.username);
  }

  closeAuth();
  renderAuthState();
  $('authForm').reset();
}

function saveCurrentView() {
  const state = getState();
  if (!state.dataset) {
    note('Сначала выберите или загрузите набор данных.', 'err');
    return;
  }

  const newView = {
    id: `view-${Date.now()}`,
    name: `${state.dataset.title} · ${state.chartType}`,
    datasetTitle: state.dataset.title,
    chartType: state.chartType,
    xColumn: state.xColumn,
    yColumns: state.yColumns,
    seriesBy: state.seriesBy,
    aggregation: state.aggregation,
    sortBy: state.sortBy,
    stacked: state.stacked,
    filters: state.filters,
    hiddenSeries: state.hiddenSeries
  };

  const list = getSavedViews();
  list.unshift(newView);
  setSavedViews(list.slice(0, 6));
  renderSavedViews();
  note('Текущий вид добавлен в библиотеку сохранённых настроек.', 'ok');
  addAuditEntry('view-saved', newView.name);
}

function exportCurrentReport() {
  const { dataset } = getState();
  if (!dataset) {
    note('Нет данных для экспорта отчёта.', 'err');
    return;
  }

  const summary = buildReportSummary(dataset, lastRows.length ? lastRows : dataset.rows, getState());
  const blob = new Blob([summary], { type: 'application/pdf;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = `${safeName(dataset.title)}-report.pdf`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
  note('PDF-отчёт создан и загружен.', 'ok');
  addAuditEntry('report-export', 'pdf');
}

// ---------- сообщения ----------
function note(text, kind = '') {
  const box = $('msgBox');
  box.innerHTML = '';
  if (!text) return;
  const d = document.createElement('div');
  d.className = 'msg ' + kind;
  d.setAttribute('role', kind === 'err' ? 'alert' : 'status');
  d.textContent = text;
  box.appendChild(d);
}

function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch (e) { /* хранилище недоступно (приватный режим) */ }
  return null;
}

// ---------- источники данных ----------
async function loadCatalog() {
  try {
    const res = await fetch('/api/datasets');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const list = await res.json();
    serverOnline = true;
    for (const item of list) {
      catalog.set(item.id, {
        id: item.id, title: item.title,
        load: async () => {
          const r = await fetch('/api/datasets/' + encodeURIComponent(item.id));
          if (!r.ok) throw new Error('Сервер вернул ошибку ' + r.status);
          const d = await r.json();
          return buildDataset(d, d.rows);
        }
      });
    }
  } catch (e) {
    // сервер недоступен (например, страница открыта через Live Server): строим примеры в браузере
    serverOnline = false;
    for (const demo of DEMOS) {
      catalog.set(demo.id, { id: demo.id, title: demo.title, load: async () => buildDataset(demo, demo.generate()) });
    }
  }
  $('dataset').innerHTML = [...catalog.values()].map((c) => `<option value="${esc(c.id)}">Пример: ${esc(c.title)}</option>`).join('');
}

async function openDataset(id) {
  try {
    const ds = await catalog.get(id).load();
    applyDataset(ds);
  } catch (e) {
    note('Не удалось загрузить набор данных: ' + e.message, 'err');
  }
}

function applyDataset(ds) {
  populateControls(ds);
  buildFilters($('filters'), ds);
  lastKey = '';
  setState({ dataset: ds, ...defaultsFor(ds) });
}

async function handleFile(file) {
  if (!file) return;
  if (file.size > MAX_BYTES) {
    note('Файл «' + file.name + '» больше 10 МБ. Сократите таблицу или оставьте только нужные столбцы.', 'err');
    return;
  }

  try {
    let raw;
    if (/\.xlsx?$/i.test(file.name)) {
      if (typeof XLSX === 'undefined') {
        note('Поддержка Excel требует подключения внешней библиотеки XLSX. Проверьте интернет-соединение и обновите страницу.', 'err');
        return;
      }
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      raw = XLSX.utils.sheet_to_json(sheet, { defval: '' });
      if (!raw.length) throw new Error('Лист Excel пустой. Проверьте данные и выберите лист с таблицей.');
    } else {
      const reader = new FileReader();
      const text = await new Promise((resolve, reject) => {
        reader.onerror = () => reject(new Error('Не удалось прочитать файл «' + file.name + '». Попробуйте выбрать его ещё раз.'));
        reader.onload = () => resolve(String(reader.result));
        reader.readAsText(file, 'utf-8');
      });
      raw = parseText(text, file.name);
    }

    const ds = buildDataset({ id: 'user', title: file.name.replace(/\.[^.]+$/, '') }, raw);
    catalog.set('user', { id: 'user', title: file.name, load: async () => ds });
    const old = $('dataset').querySelector('option[value="user"]');
    if (old) old.remove();
    const opt = document.createElement('option');
    opt.value = 'user';
    opt.textContent = 'Ваш файл: ' + file.name;
    $('dataset').appendChild(opt);
    $('dataset').value = 'user';
    applyDataset(ds);
    note('Загружено записей: ' + nf.format(ds.rows.length) + ', столбцов: ' + ds.columns.length +
      (ds.missing ? '. Пропущенных или нечитаемых значений: ' + nf.format(ds.missing) + '.' : '.'), 'ok');
  } catch (e) {
    note(e.message + ' Текущие данные не изменились.', 'err');
  }
}

// ---------- отрисовка ----------
function toggleSeries(name) {
  const hidden = new Set(getState().hiddenSeries);
  if (hidden.has(name)) hidden.delete(name); else hidden.add(name);
  setState({ hiddenSeries: [...hidden] });
}

function render(s) {
  if (!s.dataset) return;
  syncControls(s);
  syncFilters($('filters'), s.filters);
  const ds = s.dataset;
  const rows = applyFilters(ds.rows, ds, s.filters);
  lastRows = rows;

  // масштаб сбрасывается, когда меняются данные или оси, но не тема оформления
  const key = JSON.stringify([ds.id, s.chartType, s.xColumn, s.yColumns, s.seriesBy, s.aggregation, s.sortBy, s.filters]);
  const resetZoom = key !== lastKey;
  lastKey = key;

  $('chartTitle').textContent = ds.title;
  if (!rows.length) {
    destroyChart();
    $('chartSub').textContent = 'Под выбранные фильтры не подходит ни одна запись. Верните отмеченные значения или расширьте период.';
    $('stats').innerHTML = '';
    $('chartSummary').textContent = 'Нет данных для диаграммы.';
    renderOverviewMetrics(s, rows, null, 0);
    setTableData(ds, rows, resetZoom);
    return;
  }

  const o = {
    x: s.xColumn,
    ys: s.chartType === 'pie' ? s.yColumns.slice(0, 1) : s.yColumns,
    agg: s.aggregation,
    seriesBy: s.chartType === 'pie' ? '' : s.seriesBy,
    sort: s.sortBy
  };
  let model, count, summary;
  if (s.chartType === 'scatter') {
    model = scatterPoints(rows, o);
    count = model.reduce((n, g) => n + g.points.length, 0);
    summary = `Точечная диаграмма: ${count} точек, ${model.length} серий.`;
    $('chartSub').textContent = `${o.x} → ${o.ys.join(', ')}${o.seriesBy ? ' · серии: ' + o.seriesBy : ''}`;
  } else {
    model = aggregate(rows, ds, o);
    count = model.keys.length;
    const first = model.series[0];
    const vals = first ? first.data.filter((v) => v !== null) : [];
    summary = `${TYPE_NAMES[s.chartType]} диаграмма: ${count} категорий, ${model.series.length} серий.` +
      (vals.length ? ` Для первой серии «${first.name}»: минимум ${nf.format(Math.min(...vals))}, максимум ${nf.format(Math.max(...vals))}.` : '');
    const what = o.agg === 'count' ? AGG_NAMES.count : AGG_NAMES[o.agg] + ': ' + (o.seriesBy ? o.ys[0] : o.ys.join(', '));
    $('chartSub').textContent = `${what} по «${o.x}»${o.seriesBy ? ' · серии: ' + o.seriesBy : ''}${ds.unit ? ' · ' + ds.unit : ''}`;
  }

  try {
    renderChart($('chart'), buildConfig(model, s, toggleSeries), { resetZoom, hidden: s.hiddenSeries });
  } catch (e) {
    note(e.message, 'err');
  }
  $('chartSummary').textContent = summary;
  $('chart').setAttribute('aria-label', summary);
  renderStats(s, rows, model, count);
  renderOverviewMetrics(s, rows, model, count);
  renderAiInsights(s, rows, model);
  setTableData(ds, rows, resetZoom);
}

function renderAiInsights(s, rows, model) {
  const panel = $('aiInsights');
  if (!panel) return;
  const dataset = s.dataset;

  const insights = generateAIInsights(dataset, rows, {
    xColumn: s.xColumn,
    yColumns: s.yColumns,
    seriesBy: s.seriesBy,
    aggregation: s.aggregation,
    chartType: s.chartType
  });

  panel.innerHTML = insights.map((item) => `
    <li class="ai-item ${item.severity || 'info'}">
      <div class="ai-item__head">
        <strong>${esc(item.title)}</strong>
        <span>${esc(item.severity || 'info')}</span>
      </div>
      <p>${esc(item.detail)}</p>
      <small>${esc(item.recommendation)}</small>
    </li>
  `).join('');
}

function renderOverviewMetrics(s, rows, model, count) {
  const ds = s.dataset;
  const totalRecords = ds ? ds.rows.length : 0;
  const filteredRecords = rows ? rows.length : 0;
  const seriesCount = model && model.series ? model.series.length : 0;
  const quality = ds && ds.rows.length ? Math.max(0, Math.min(100, 100 - Math.round(((ds.missing || 0) / ds.rows.length) * 100))) : 0;
  const viewLabel = s.chartType === 'scatter' ? 'Точечная модель' : TYPE_NAMES[s.chartType] || 'График';

  const kpiRecords = $('kpiRecords');
  const kpiRecordsMeta = $('kpiRecordsMeta');
  const kpiSeries = $('kpiSeries');
  const kpiSeriesMeta = $('kpiSeriesMeta');
  const kpiQuality = $('kpiQuality');
  const kpiQualityMeta = $('kpiQualityMeta');
  const kpiModel = $('kpiModel');
  const kpiModelMeta = $('kpiModelMeta');

  if (kpiRecords) {
    kpiRecords.textContent = filteredRecords ? nf.format(filteredRecords) : '0';
    kpiRecordsMeta.textContent = totalRecords ? `${nf.format(filteredRecords)} из ${nf.format(totalRecords)} активных строк` : 'Нет данных';
  }
  if (kpiSeries) {
    kpiSeries.textContent = String(seriesCount || 0);
    kpiSeriesMeta.textContent = seriesCount ? `${seriesCount} групп данных` : 'Нет групп';
  }
  if (kpiQuality) {
    kpiQuality.textContent = `${quality}%`;
    kpiQualityMeta.textContent = quality > 95 ? 'Высокое качество' : quality > 80 ? 'Данные в порядке' : 'Требует проверки';
  }
  if (kpiModel) {
    kpiModel.textContent = viewLabel;
    kpiModelMeta.textContent = `${s.chartType === 'pie' ? 'Показатели' : 'Агрегирование'} · ${s.aggregation}`;
  }
}

function renderStats(s, rows, model, count) {
  const ds = s.dataset;
  const items = [['Записей', nf.format(rows.length) + ' из ' + nf.format(ds.rows.length)],
    [s.chartType === 'scatter' ? 'Точек' : 'Категорий', nf.format(count)]];
  if (s.chartType !== 'scatter' && model.series.length) {
    const vals = model.series.filter((x) => !s.hiddenSeries.includes(x.name)).flatMap((x) => x.data).filter((v) => v !== null);
    if (vals.length) {
      items.push(['Минимум', nf.format(Math.min(...vals))], ['Максимум', nf.format(Math.max(...vals))],
        ['Среднее', nf.format(vals.reduce((a, b) => a + b, 0) / vals.length)]);
    }
  }
  if (ds.missing) items.push(['Пропусков в данных', nf.format(ds.missing)]);
  $('stats').innerHTML = items.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
}

// ---------- события ----------
function bindEvents() {
  $('dataset').addEventListener('change', (e) => openDataset(e.target.value));
  $('file').addEventListener('change', (e) => { handleFile(e.target.files[0]); e.target.value = ''; });
  $('resetFilters').addEventListener('click', resetFilters);
  $('zIn').addEventListener('click', () => zoomBy(1.3));
  $('zOut').addEventListener('click', () => zoomBy(0.75));
  $('zReset').addEventListener('click', resetView);

  $('pngBtn').addEventListener('click', () => {
    if (!getChart()) return note('Сначала постройте диаграмму: сейчас нет данных для экспорта.', 'err');
    exportPNG($('chart'), themeColors().surface, safeName(getState().dataset.title));
  });
  $('csvBtn').addEventListener('click', () => {
    const s = getState();
    exportCSV(lastRows, s.dataset.columns, safeName(s.dataset.title));
  });

  $('pdfBtn').addEventListener('click', () => {
    exportCurrentReport();
  });

  $('saveViewBtn').addEventListener('click', saveCurrentView);

  $('restoreViewBtn').addEventListener('click', () => {
    const views = getSavedViews();
    if (!views.length) return note('Сохранённый вид не найден. Сначала сохраните текущую конфигурацию.', 'err');
    const saved = views[0];
    setState({
      chartType: saved.chartType || getState().chartType,
      xColumn: saved.xColumn || getState().xColumn,
      yColumns: saved.yColumns || getState().yColumns,
      seriesBy: saved.seriesBy || '',
      aggregation: saved.aggregation || getState().aggregation,
      sortBy: saved.sortBy || getState().sortBy,
      stacked: !!saved.stacked,
      filters: saved.filters || getState().filters,
      hiddenSeries: saved.hiddenSeries || []
    });
    note('Сохранённый вид восстановлен.', 'ok');
    addAuditEntry('view-restored', saved.name);
  });

  $('userBtn').addEventListener('click', openAuth);
  $('closeAuth').addEventListener('click', closeAuth);
  document.querySelectorAll('.auth-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const mode = tab.dataset.authMode || 'login';
      document.querySelectorAll('.auth-tab').forEach((item) => item.classList.toggle('active', item === tab));
      const button = $('authSubmit');
      if (button) button.textContent = mode === 'register' ? 'Зарегистрироваться' : 'Войти';
      button.dataset.authMode = mode;
      $('authTitle').textContent = mode === 'register' ? 'Регистрация в BI-платформе' : 'Вход в BI-платформу';
    });
  });

  $('authForm').addEventListener('submit', (event) => {
    const mode = $('authSubmit').dataset.authMode === 'register' ? 'register' : 'login';
    submitAuth(event, mode);
  });

  $('logoutBtn').addEventListener('click', () => {
    setCurrentUser(null);
    renderAuthState();
    note('Сессия закрыта.', 'ok');
    addAuditEntry('logout', 'user-logout');
    openAuth();
  });

  $('themeBtn').addEventListener('click', () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    const next = dark ? 'light' : 'dark';
    root.dataset.theme = next;
    store('ic-theme', next);
    setState({ theme: next });
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => setState({}));

  document.querySelectorAll('.nav-item').forEach((button) => {
    button.addEventListener('click', () => {
      document.querySelectorAll('.nav-item').forEach((item) => item.classList.toggle('active', item === button));
      const target = document.getElementById(button.dataset.target);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  // перетаскивание файла на страницу
  let depth = 0;
  window.addEventListener('dragenter', (e) => {
    if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { depth++; $('drop').classList.add('on'); }
  });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) $('drop').classList.remove('on'); });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    depth = 0;
    $('drop').classList.remove('on');
    handleFile(e.dataTransfer.files[0]);
  });
}

async function start() {
  const theme = store('ic-theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;

  ensureDefaultUsers();
  renderAuthState();
  renderSavedViews();
  renderAdminUsers();

  initControls();
  initTable({ table: $('tbl'), search: $('search'), prev: $('prev'), next: $('next'), info: $('pageInfo') });
  subscribe(render);
  bindEvents();

  await loadCatalog();
  const navStatus = $('navStatus');
  if (navStatus) navStatus.textContent = serverOnline ? 'Live' : 'Demo';
  if (!serverOnline) note('Сервер не найден, поэтому примеры построены прямо в браузере. Загрузка своих файлов работает как обычно.');
  await openDataset([...catalog.keys()][0]);
  renderSavedViews();
  renderAdminUsers();
}

start();
