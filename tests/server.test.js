import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server/index.js';

let server, base;

before(async () => {
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = 'http://localhost:' + server.address().port;
});
after(() => server.close());

test('GET /api/health', async () => {
  const res = await fetch(base + '/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok' });
});

test('GET /api/datasets возвращает список из четырёх наборов', async () => {
  const list = await (await fetch(base + '/api/datasets')).json();
  assert.equal(list.length, 4);
  assert.ok(list.every((d) => d.id && d.title && d.rows > 0));
});

test('GET /api/datasets/:id и ошибка 404', async () => {
  const d = await (await fetch(base + '/api/datasets/sales')).json();
  assert.equal(d.rows.length, 144);
  assert.equal((await fetch(base + '/api/datasets/nope')).status, 404);
});

test('главная страница и защитные заголовки', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  assert.match(await res.text(), /Интерактивные диаграммы/);
});

test('защита от выхода за пределы каталога public', async () => {
  const res = await fetch(base + '/..%2fserver%2findex.js');
  assert.notEqual(res.status, 200);
});
