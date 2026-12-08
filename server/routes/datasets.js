
// REST API: GET /api/datasets, GET /api/datasets/:id

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'data'
);

const JSON_TYPE = 'application/json; charset=utf-8';

async function loadAll() {
  const files = (await readdir(DATA_DIR))
    .filter((file) => file.endsWith('.json'))
    .filter((file) => file !== 'auth-store.json')
    .sort();

  const datasets = await Promise.all(
    files.map(async (file) => {
      const content = await readFile(
        path.join(DATA_DIR, file),
        'utf8'
      );

      return JSON.parse(content);
    })
  );

  return datasets.filter(
    (dataset) =>
      dataset &&
      typeof dataset.id === 'string' &&
      Array.isArray(dataset.rows)
  );
}

export async function handleApi(pathname, res, send) {
  const json = (status, data) =>
    send(res, status, JSON_TYPE, JSON.stringify(data));

  if (pathname === '/api/health') {
    return json(200, { status: 'ok' });
  }

  if (pathname === '/api/datasets') {
    const all = await loadAll();

    return json(
      200,
      all.map((dataset) => ({
        id: dataset.id,
        title: dataset.title,
        rows: dataset.rows.length
      }))
    );
  }

  const match = /^\/api\/datasets\/([a-z0-9-]+)$/.exec(pathname);

  if (match) {
    const all = await loadAll();
    const found = all.find((dataset) => dataset.id === match[1]);

    if (!found) {
      return json(404, {
        error: 'Dataset not found.'
      });
    }

    return json(200, found);
  }

  return json(404, {
    error: 'Unknown API endpoint.'
  });
}
