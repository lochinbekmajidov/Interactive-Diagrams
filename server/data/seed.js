// Создаёт JSON-файлы демонстрационных наборов: npm run seed
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMOS } from '../../public/js/data/demo.js';

const dir = path.dirname(fileURLToPath(import.meta.url));

for (const d of DEMOS) {
  const { generate, ...meta } = d;
  const file = path.join(dir, d.id + '.json');
  await writeFile(file, JSON.stringify({ ...meta, rows: generate() }));
  console.log('Создан файл', path.basename(file));
}
