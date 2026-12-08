import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, 'data');
const DEFAULT_STORE_PATH = path.resolve(DATA_DIR, 'auth-store.json');

const ROLE_PRIORITY = {
  super_admin: 3,
  admin: 2,
  user: 1
};

const appState = {
  storage: null,
  ready: null,
  jwtSecret: null,
  storePath: null
};

export function resetAuthRuntimeState() {
  appState.storage = null;
  appState.ready = null;
  appState.jwtSecret = null;
  appState.storePath = null;
}

function getStorePath() {
  if (appState.storePath) return appState.storePath;

  if (process.env.AUTH_STORE_PATH) {
    appState.storePath = path.resolve(DATA_DIR, process.env.AUTH_STORE_PATH);
    return appState.storePath;
  }

  if (process.env.NODE_ENV === 'test') {
    appState.storePath = path.resolve(DATA_DIR, `auth-store.test.${process.pid}.${Date.now()}.json`);
    return appState.storePath;
  }

  appState.storePath = DEFAULT_STORE_PATH;
  return appState.storePath;
}

function getJwtSecret() {
  if (!appState.jwtSecret) {
    appState.jwtSecret = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
  }
  return appState.jwtSecret;
}

function normalizeRole(role) {
  const value = String(role || 'user').trim().toLowerCase();
  if (value === 'super-admin' || value === 'super_admin') return 'super_admin';
  if (value === 'administrator' || value === 'admin') return 'admin';
  return 'user';
}

function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, password_hash, sessions, passwordResets, ...rest } = user;
  return {
    ...rest,
    id: rest.id,
    username: rest.username,
    email: rest.email,
    fullName: rest.fullName || rest.full_name || rest.username,
    role: normalizeRole(rest.role),
    status: rest.status || 'active',
    createdAt: rest.createdAt || rest.created_at,
    updatedAt: rest.updatedAt || rest.updated_at,
    lastLoginAt: rest.lastLoginAt || rest.last_login_at || null
  };
}

function validateUsername(username) {
  if (!username || !String(username).trim()) return 'Username is required.';
  if (String(username).trim().length < 3) return 'Username must be at least 3 characters long.';
  if (!/^[a-zA-Z0-9._-]+$/.test(String(username).trim())) return 'Username contains unsupported characters.';
  return null;
}

function validateEmail(email) {
  if (!email || !String(email).trim()) return 'Email is required.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) return 'Enter a valid email address.';
  return null;
}

function validatePassword(password) {
  if (!password || String(password).length < 8) return 'Password must be at least 8 characters long.';
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return 'Password must contain upper/lowercase letters, number, and symbol.';
  }
  return null;
}

async function ensureDataDir() {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

async function readFallbackStore() {
  const storePath = getStorePath();
  await ensureDataDir();
  try {
    const raw = await fs.readFile(storePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { users: [], sessions: [], passwordResets: [] };
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      passwordResets: Array.isArray(parsed.passwordResets) ? parsed.passwordResets : []
    };
  } catch {
    const empty = { users: [], sessions: [], passwordResets: [] };
    await fs.writeFile(storePath, JSON.stringify(empty, null, 2));
    return empty;
  }
}

async function writeFallbackStore(store) {
  const storePath = getStorePath();
  await ensureDataDir();
  await fs.writeFile(storePath, JSON.stringify(store, null, 2));
}

async function initPostgresStorage(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_login_at TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      jti TEXT UNIQUE NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  return pool;
}

export async function initAuthStorage() {
  if (appState.ready) return appState.storage;

  appState.ready = (async () => {
    const databaseUrl = process.env.DATABASE_URL;

    if (databaseUrl) {
      try {
        const pool = new pg.Pool({
          connectionString: databaseUrl,
          max: 5,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 5000
        });
        await pool.query('SELECT 1');
        await initPostgresStorage(pool);
        appState.storage = { kind: 'postgres', pool };
        return appState.storage;
      } catch (error) {
        console.warn('PostgreSQL is not available, falling back to local auth storage:', error.message);
      }
    }

    await ensureDataDir();
    const fallback = await readFallbackStore();
    appState.storage = { kind: 'file', store: fallback };
    return appState.storage;
  })();

  await appState.ready;
  return appState.storage;
}

async function currentStore() {
  await initAuthStorage();
  return appState.storage;
}

function sessionFromUser(user, issuedAt = new Date()) {
  const jti = crypto.randomUUID();
  const expiresAt = new Date(issuedAt.getTime() + (Number(process.env.JWT_TTL_SECONDS || 86400) * 1000));
  const token = jwt.sign(
    {
      sub: user.id,
      username: user.username,
      email: user.email,
      role: normalizeRole(user.role),
      jti,
      exp: Math.floor(expiresAt.getTime() / 1000)
    },
    getJwtSecret(),
    { algorithm: 'HS256' }
  );

  return { token, jti, expiresAt };
}

async function findUserByCriteria(criteria, value) {
  const storage = await currentStore();

  if (storage.kind === 'postgres') {
    const query = criteria === 'username'
      ? 'SELECT * FROM users WHERE username = $1 LIMIT 1'
      : 'SELECT * FROM users WHERE email = $1 LIMIT 1';
    const result = await storage.pool.query(query, [value]);
    return result.rows[0] ? sanitizeUser(result.rows[0]) : null;
  }

  const store = await readFallbackStore();
  const matches = store.users.find((user) => user[criteria] === value);
  return matches ? sanitizeUser(matches) : null;
}

async function findUserById(userId) {
  const storage = await currentStore();

  if (storage.kind === 'postgres') {
    const result = await storage.pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [userId]);
    return result.rows[0] ? sanitizeUser(result.rows[0]) : null;
  }

  const store = await readFallbackStore();
  const user = store.users.find((item) => item.id === userId);
  return user ? sanitizeUser(user) : null;
}

async function listUsersFromStore() {
  const storage = await currentStore();

  if (storage.kind === 'postgres') {
    const result = await storage.pool.query('SELECT * FROM users ORDER BY created_at DESC');
    return result.rows.map((user) => sanitizeUser(user));
  }

  const store = await readFallbackStore();
  return store.users.map((user) => sanitizeUser(user));
}

async function writeUserRecord(user) {
  const storage = await currentStore();

  if (storage.kind === 'postgres') {
    await storage.pool.query(
      `INSERT INTO users (id, username, email, password_hash, full_name, role, status, created_at, updated_at, last_login_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW(), NOW())`,
      [user.id, user.username, user.email, user.passwordHash, user.fullName, normalizeRole(user.role), user.status || 'active']
    );
    return;
  }

  const fallback = await readFallbackStore();
  fallback.users.push(user);
  await writeFallbackStore(fallback);
}

async function updateUserWithoutPassword(userId, changes) {
  const storage = await currentStore();

  if (storage.kind === 'postgres') {
    const entries = Object.entries(changes);
    if (!entries.length) return;
    const assignments = entries.map(([key, value], index) => `${key} = $${index + 1}`).join(', ');
    const params = entries.map(([, value]) => value);
    await storage.pool.query(`UPDATE users SET ${assignments}, updated_at = NOW() WHERE id = $${params.length + 1}`, [...params, userId]);
    return;
  }

  const fallback = await readFallbackStore();
  const index = fallback.users.findIndex((user) => user.id === userId);
  if (index === -1) return;
  fallback.users[index] = { ...fallback.users[index], ...changes };
  await writeFallbackStore(fallback);
}

async function setSessionForUser(userId, jti, expiresAt) {
  const storage = await currentStore();

  if (storage.kind === 'postgres') {
    await storage.pool.query(
      `INSERT INTO sessions (id, user_id, jti, expires_at, created_at) VALUES ($1, $2, $3, $4, NOW()) ON CONFLICT (jti) DO UPDATE SET expires_at = EXCLUDED.expires_at`,
      [crypto.randomUUID(), userId, jti, expiresAt]
    );
    return;
  }

  const fallback = await readFallbackStore();
  const existingIndex = fallback.sessions.findIndex((session) => session.jti === jti);
  const sessionEntry = { id: crypto.randomUUID(), userId, jti, expiresAt: expiresAt.toISOString ? expiresAt.toISOString() : new Date(expiresAt).toISOString() };
  if (existingIndex >= 0) fallback.sessions[existingIndex] = sessionEntry;
  else fallback.sessions.push(sessionEntry);
  await writeFallbackStore(fallback);
}

async function deleteSessionByJti(jti) {
  const storage = await currentStore();

  if (storage.kind === 'postgres') {
    await storage.pool.query('DELETE FROM sessions WHERE jti = $1', [jti]);
    return;
  }

  const fallback = await readFallbackStore();
  fallback.sessions = fallback.sessions.filter((session) => session.jti !== jti);
  await writeFallbackStore(fallback);
}

async function findSessionByJti(jti) {
  const storage = await currentStore();

  if (storage.kind === 'postgres') {
    const result = await storage.pool.query('SELECT * FROM sessions WHERE jti = $1 LIMIT 1', [jti]);
    return result.rows[0] || null;
  }

  const fallback = await readFallbackStore();
  return fallback.sessions.find((session) => session.jti === jti) || null;
}

async function createPasswordResetRecord(userId, token) {
  const storage = await currentStore();
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

  if (storage.kind === 'postgres') {
    await storage.pool.query(
      `INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_at) VALUES ($1, $2, $3, $4, NOW())`,
      [crypto.randomUUID(), userId, tokenHash, expiresAt]
    );
    return { resetToken: token, expiresAt };
  }

  const fallback = await readFallbackStore();
  fallback.passwordResets.push({ id: crypto.randomUUID(), userId, tokenHash, expiresAt: expiresAt.toISOString() });
  await writeFallbackStore(fallback);
  return { resetToken: token, expiresAt };
}

async function verifyResetToken(token) {
  const storage = await currentStore();
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

  if (storage.kind === 'postgres') {
    const result = await storage.pool.query(
      `SELECT * FROM password_resets WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() ORDER BY created_at DESC LIMIT 1`,
      [tokenHash]
    );
    return result.rows[0] || null;
  }

  const fallback = await readFallbackStore();
  const reset = fallback.passwordResets.find((entry) => entry.tokenHash === tokenHash && !entry.usedAt && new Date(entry.expiresAt) > new Date());
  return reset || null;
}

async function consumeResetToken(token) {
  const storage = await currentStore();
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

  if (storage.kind === 'postgres') {
    await storage.pool.query(
      `UPDATE password_resets SET used_at = NOW() WHERE token_hash = $1 AND used_at IS NULL`,
      [tokenHash]
    );
    return;
  }

  const fallback = await readFallbackStore();
  fallback.passwordResets = fallback.passwordResets.map((entry) => (
    entry.tokenHash === tokenHash && !entry.usedAt ? { ...entry, usedAt: new Date().toISOString() } : entry
  ));
  await writeFallbackStore(fallback);
}

async function updateUserRole(userId, role) {
  const roleName = normalizeRole(role);
  if (!['super_admin', 'admin', 'user'].includes(roleName)) {
    throw new Error('Unsupported role.');
  }
  await updateUserWithoutPassword(userId, { role: roleName, updatedAt: new Date().toISOString() });
  return findUserById(userId);
}

async function updateUserStatus(userId, status) {
  const input = String(status || 'active').toLowerCase();
  const safe = input === 'inactive' ? 'inactive' : 'active';
  await updateUserWithoutPassword(userId, { status: safe, updatedAt: new Date().toISOString() });
  return findUserById(userId);
}

export async function registerUser({ username, email, password, fullName }) {
  const cleanUsername = String(username || '').trim();
  const cleanEmail = String(email || '').trim();
  const cleanFullName = String(fullName || '').trim() || cleanUsername;

  const usernameError = validateUsername(cleanUsername);
  if (usernameError) throw Object.assign(new Error(usernameError), { status: 400, code: 'INVALID_USERNAME' });

  const emailError = validateEmail(cleanEmail);
  if (emailError) throw Object.assign(new Error(emailError), { status: 400, code: 'INVALID_EMAIL' });

  const passwordError = validatePassword(password);
  if (passwordError) throw Object.assign(new Error(passwordError), { status: 400, code: 'INVALID_PASSWORD' });

  const existingUsername = await findUserByCriteria('username', cleanUsername);
  if (existingUsername) throw Object.assign(new Error('This username is already in use.'), { status: 409, code: 'USERNAME_EXISTS' });

  const existingEmail = await findUserByCriteria('email', cleanEmail);
  if (existingEmail) throw Object.assign(new Error('This email is already registered.'), { status: 409, code: 'EMAIL_EXISTS' });

  const passwordHash = await bcrypt.hash(password, 12);
  const user = {
    id: crypto.randomUUID(),
    username: cleanUsername,
    email: cleanEmail,
    fullName: cleanFullName,
    passwordHash,
    role: 'user',
    status: 'active',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    lastLoginAt: null
  };

  await writeUserRecord(user);
  return sanitizeUser(user);
}

export async function loginUser({ username, password }) {
  const cleanUsername = String(username || '').trim();
  const cleanPassword = String(password || '');

  const user = await findUserByCriteria('username', cleanUsername) || await findUserByCriteria('email', cleanUsername);
  if (!user) {
    throw Object.assign(new Error('Invalid username or password.'), { status: 401, code: 'INVALID_CREDENTIALS' });
  }

  const storage = await currentStore();
  let storedUser = null;
  if (storage.kind === 'postgres') {
    const result = await storage.pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [user.id]);
    storedUser = result.rows[0];
  } else {
    const fallback = await readFallbackStore();
    storedUser = fallback.users.find((item) => item.id === user.id) || null;
  }

  if (!storedUser) throw Object.assign(new Error('User not found.'), { status: 404, code: 'USER_NOT_FOUND' });
  const isValid = await bcrypt.compare(cleanPassword, storedUser.passwordHash || storedUser.password_hash);
  if (!isValid) throw Object.assign(new Error('Invalid username or password.'), { status: 401, code: 'INVALID_CREDENTIALS' });
  if (storedUser.status && storedUser.status !== 'active') throw Object.assign(new Error('This account is disabled.'), { status: 403, code: 'ACCOUNT_DISABLED' });

  const issuedAt = new Date();
  const { token, jti, expiresAt } = sessionFromUser(storedUser, issuedAt);
  await setSessionForUser(storedUser.id, jti, expiresAt);
  await updateUserWithoutPassword(storedUser.id, { lastLoginAt: issuedAt.toISOString(), updatedAt: issuedAt.toISOString() });
  return {
    user: sanitizeUser(storedUser),
    token,
    expiresAt: expiresAt.toISOString(),
    sessionId: jti
  };
}

export async function getCurrentUserFromRequest(req) {
  const authHeader = req.headers.authorization || '';
  let token = '';

  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookieHeader = req.headers.cookie || '';
    const match = cookieHeader.match(/(?:^|;\s*)auth_token=([^;]+)/);
    token = match ? decodeURIComponent(match[1]) : '';
  }

  if (!token) return null;

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    const session = await findSessionByJti(decoded.jti);
    if (!session) return null;
    const now = new Date();
    const expiry = new Date(session.expiresAt || session.expires_at || 0);
    if (Number.isNaN(expiry.getTime()) || expiry <= now) {
      await deleteSessionByJti(decoded.jti);
      return null;
    }
    const user = await findUserById(decoded.sub);
    return user && user.status !== 'inactive' ? user : null;
  } catch {
    return null;
  }
}

export async function requireAuth(req) {
  const user = await getCurrentUserFromRequest(req);
  if (!user) {
    throw Object.assign(new Error('Authentication required.'), { status: 401, code: 'AUTH_REQUIRED' });
  }
  return user;
}

export async function requireRole(req, allowedRoles) {
  const user = await requireAuth(req);
  const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
  const normalizedRoles = roles.map((item) => normalizeRole(item));
  if (!normalizedRoles.includes(normalizeRole(user.role))) {
    throw Object.assign(new Error('Access denied.'), { status: 403, code: 'FORBIDDEN' });
  }
  return user;
}

export async function logoutUser(req) {
  const token = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim()
    : ((req.headers.cookie || '').match(/(?:^|;\s*)auth_token=([^;]+)/) || [])[1] || '';

  if (!token) return { success: true };

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    if (decoded.jti) await deleteSessionByJti(decoded.jti);
    return { success: true };
  } catch {
    return { success: true };
  }
}

export async function requestPasswordReset(email) {
  const cleanEmail = String(email || '').trim();
  const emailError = validateEmail(cleanEmail);
  if (emailError) throw Object.assign(new Error(emailError), { status: 400, code: 'INVALID_EMAIL' });

  const user = await findUserByCriteria('email', cleanEmail);
  if (!user) {
    return {
      message: 'If this account exists, a password reset link was generated and is available for the next hour.',
      resetToken: process.env.NODE_ENV === 'test' || process.env.ALLOW_RESET_TOKEN_IN_RESPONSE === 'true' ? crypto.randomUUID() : undefined
    };
  }

  const token = crypto.randomBytes(20).toString('hex');
  const { resetToken } = await createPasswordResetRecord(user.id, token);
  return {
    message: 'If this account exists, a password reset link was generated and is available for the next hour.',
    resetToken: process.env.NODE_ENV === 'test' || process.env.ALLOW_RESET_TOKEN_IN_RESPONSE === 'true' ? resetToken : undefined
  };
}

export async function resetPassword({ token, newPassword }) {
  const cleanToken = String(token || '').trim();
  const passwordError = validatePassword(newPassword);
  if (!cleanToken) throw Object.assign(new Error('Reset token is required.'), { status: 400, code: 'INVALID_TOKEN' });
  if (passwordError) throw Object.assign(new Error(passwordError), { status: 400, code: 'INVALID_PASSWORD' });

  const record = await verifyResetToken(cleanToken);
  if (!record) throw Object.assign(new Error('Password reset token is invalid or expired.'), { status: 400, code: 'INVALID_TOKEN' });

  const user = await findUserById(record.userId || record.user_id);
  if (!user) throw Object.assign(new Error('User not found.'), { status: 404, code: 'USER_NOT_FOUND' });

  const passwordHash = await bcrypt.hash(newPassword, 12);
  await updateUserWithoutPassword(user.id, { passwordHash, updatedAt: new Date().toISOString() });
  await consumeResetToken(cleanToken);
  return { success: true, message: 'Password was updated successfully.' };
}

export async function getUsersForAdmin() {
  const users = await listUsersFromStore();
  return users.map((user) => ({
    id: user.id,
    username: user.username,
    email: user.email,
    fullName: user.fullName,
    role: normalizeRole(user.role),
    status: user.status || 'active',
    createdAt: user.createdAt
  }));
}

export async function updateUserAdmin(userId, data = {}) {
  const role = data.role ? normalizeRole(data.role) : undefined;
  const status = data.status ? String(data.status).toLowerCase() === 'inactive' ? 'inactive' : 'active' : undefined;

  if (!userId) throw Object.assign(new Error('User id is required.'), { status: 400, code: 'INVALID_USER_ID' });

  if (role) await updateUserRole(userId, role);
  if (status) await updateUserStatus(userId, status);
  return getUsersForAdmin();
}

export async function buildAdminSummary() {
  const users = await getUsersForAdmin();
  return {
    totalUsers: users.length,
    activeUsers: users.filter((user) => user.status !== 'inactive').length,
    adminUsers: users.filter((user) => ['admin', 'super_admin'].includes(user.role)).length,
    userRoleCounts: {
      user: users.filter((user) => user.role === 'user').length,
      admin: users.filter((user) => user.role === 'admin').length,
      super_admin: users.filter((user) => user.role === 'super_admin').length
    }
  };
}

export function hasRequiredAccess(user, roles) {
  const allowed = Array.isArray(roles) ? roles : [roles];
  return allowed.includes(normalizeRole(user?.role || 'user')) || normalizeRole(user?.role || 'user') === 'super_admin';
}

export function roleOrder(role) {
  return ROLE_PRIORITY[normalizeRole(role)] || 0;
}

export function getAudienceMode() {
  return process.env.NODE_ENV === 'production' ? 'production' : 'development';
}
