import { initAuthStorage } from '../auth.js';

try {
  await initAuthStorage();
  console.log('Authentication storage initialized.');
} catch (error) {
  console.error('Migration failed:', error.message);
  process.exitCode = 1;
}
