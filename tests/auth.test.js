
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from '../server/index.js';

// Faqat test jarayonida reset tokenni olishga ruxsat beramiz.
process.env.ALLOW_RESET_TOKEN_IN_RESPONSE = 'true';

let server;
let base;

const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
const password = 'StrongPass!123';

async function post(path, body) {
  return fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, resolve));
  base = 'http://localhost:' + server.address().port;
});

after(() => {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

test('POST /api/auth/register creates a stored user', async () => {
  const username = 'alice' + suffix;

  const res = await post('/api/auth/register', {
    username,
    email: `${username}@example.com`,
    password,
    fullName: 'Alice Johnson'
  });

  assert.equal(res.status, 201);

  const data = await res.json();

  assert.equal(data.user.username, username);
  assert.equal(data.user.role, 'user');
  assert.ok(data.user.id);
  assert.ok(!data.user.password);
  assert.ok(!data.user.passwordHash);
});

test('POST /api/auth/login returns a JWT and session user', async () => {
  const username = 'bob' + suffix;

  const register = await post('/api/auth/register', {
    username,
    email: `${username}@example.com`,
    password,
    fullName: 'Bob Smith'
  });

  assert.equal(register.status, 201);

  const res = await post('/api/auth/login', {
    username,
    password
  });

  assert.equal(res.status, 200);

  const data = await res.json();

  assert.ok(data.token);
  assert.equal(data.user.username, username);
  assert.equal(data.user.role, 'user');
});

test('GET /api/admin/users rejects unauthorized clients', async () => {
  const res = await fetch(base + '/api/admin/users');

  assert.equal(res.status, 401);
});

test('POST /api/auth/forgot-password and reset-password flow works', async () => {
  const username = 'charlie' + suffix;
  const email = `${username}@example.com`;

  // Avval foydalanuvchini ro‘yxatdan o‘tkazamiz.
  const register = await post('/api/auth/register', {
    username,
    email,
    password,
    fullName: 'Charlie Brown'
  });

  assert.equal(register.status, 201);

  // Keyin parolni tiklashni so‘raymiz.
  const request = await post('/api/auth/forgot-password', {
    email
  });

  assert.equal(request.status, 200);

  const requestData = await request.json();

  assert.ok(requestData.resetToken);

  // Haqiqiy token bilan yangi parol o‘rnatamiz.
  const resetRes = await post('/api/auth/reset-password', {
    token: requestData.resetToken,
    newPassword: 'NewStrongPass!123'
  });

  assert.equal(resetRes.status, 200);

  // Yangi parol bilan login tekshiruvi.
  const login = await post('/api/auth/login', {
    username,
    password: 'NewStrongPass!123'
  });

  assert.equal(login.status, 200);

  const loginData = await login.json();
  assert.ok(loginData.token);
});
