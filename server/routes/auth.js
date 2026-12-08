
import {
  registerUser,
  loginUser,
  getCurrentUserFromRequest,
  logoutUser,
  requestPasswordReset,
  resetPassword,
  getUsersForAdmin,
  updateUserAdmin,
  buildAdminSummary,
  hasRequiredAccess
} from '../auth.js';

const JSON_TYPE = 'application/json; charset=utf-8';

function json(res, status, payload, send, headers = {}) {
  return send(
    res,
    status,
    JSON_TYPE,
    JSON.stringify(payload),
    headers
  );
}

async function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';

    req.on('data', (chunk) => {
      raw += chunk;

      if (raw.length > 1_000_000) {
        req.destroy();
        reject(new Error('Request body is too large.'));
      }
    });

    req.on('end', () => {
      if (!raw) return resolve({});

      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body.'));
      }
    });

    req.on('error', reject);
  });
}

export async function handleAuthRoute(req, res, pathname, send) {

  // CURRENT USER
  if (pathname === '/api/auth/me') {
    if (req.method !== 'GET') {
      return json(res, 405, { error: 'Method not allowed.' }, send);
    }

    const user = await getCurrentUserFromRequest(req);

    if (!user) {
      return json(res, 401, {
        error: 'Authentication required.'
      }, send);
    }

    return json(res, 200, { user }, send);
  }

  // REGISTER
  if (pathname === '/api/auth/register') {
    if (req.method !== 'POST') {
      return json(res, 405, { error: 'Method not allowed.' }, send);
    }

    try {
      const body = await readBody(req);
      const user = await registerUser(body);

      return json(res, 201, {
        message: 'Registration successful.',
        user
      }, send);

    } catch (error) {
      return json(res, error.status || 400, {
        error: error.message
      }, send);
    }
  }

  // LOGIN
  if (pathname === '/api/auth/login') {
    if (req.method !== 'POST') {
      return json(res, 405, { error: 'Method not allowed.' }, send);
    }

    try {
      const body = await readBody(req);
      const data = await loginUser(body);

      const maxAge = Math.max(
        0,
        Math.floor(
          (new Date(data.expiresAt).getTime() - Date.now()) / 1000
        )
      );

      const cookie = [
        `auth_token=${encodeURIComponent(data.token)}`,
        'Path=/',
        'HttpOnly',
        'SameSite=Strict',
        `Max-Age=${maxAge}`,
        ...(process.env.NODE_ENV === 'production' ? ['Secure'] : [])
      ].join('; ');

      return json(res, 200, {
        message: 'Login successful.',
        user: data.user,
        expiresAt: data.expiresAt
      }, send, {
        'Set-Cookie': cookie
      });

    } catch (error) {
      return json(res, error.status || 401, {
        error: error.message
      }, send);
    }
  }

  // LOGOUT
  if (pathname === '/api/auth/logout') {
    if (req.method !== 'POST') {
      return json(res, 405, { error: 'Method not allowed.' }, send);
    }

    const result = await logoutUser(req);

    const clearCookie = [
      'auth_token=',
      'Path=/',
      'HttpOnly',
      'SameSite=Strict',
      'Max-Age=0',
      ...(process.env.NODE_ENV === 'production' ? ['Secure'] : [])
    ].join('; ');

    return json(res, 200, result, send, {
      'Set-Cookie': clearCookie
    });
  }

  // FORGOT PASSWORD
  if (pathname === '/api/auth/forgot-password') {
    if (req.method !== 'POST') {
      return json(res, 405, { error: 'Method not allowed.' }, send);
    }

    try {
      const body = await readBody(req);

      const result = await requestPasswordReset(
        body.email || body.username || ''
      );

      return json(res, 200, result, send);

    } catch (error) {
      return json(res, error.status || 400, {
        error: error.message
      }, send);
    }
  }

  // RESET PASSWORD
  if (pathname === '/api/auth/reset-password') {
    if (req.method !== 'POST') {
      return json(res, 405, { error: 'Method not allowed.' }, send);
    }

    try {
      const body = await readBody(req);

      const result = await resetPassword({
        token: body.token || body.resetToken,
        newPassword: body.newPassword || body.password
      });

      return json(res, 200, result, send);

    } catch (error) {
      return json(res, error.status || 400, {
        error: error.message
      }, send);
    }
  }

  return null;
}


// ADMIN ROUTES
export async function handleAdminRoute(req, res, pathname, send) {

  const authError = () => json(res, 401, {
    error: 'Authentication required.'
  }, send);

  // GET ALL USERS
  if (pathname === '/api/admin/users') {
    if (req.method !== 'GET') {
      return json(res, 405, { error: 'Method not allowed.' }, send);
    }

    try {
      const user = await getCurrentUserFromRequest(req);

      if (!user) return authError();

      if (!hasRequiredAccess(user, ['admin', 'super_admin'])) {
        return json(res, 403, {
          error: 'Access denied.'
        }, send);
      }

      const users = await getUsersForAdmin();

      return json(res, 200, { users }, send);

    } catch (error) {
      return json(res, error.status || 500, {
        error: error.message
      }, send);
    }
  }

  // UPDATE USER ROLE OR STATUS
  const match = /^\/api\/admin\/users\/([^/]+)\/(role|status)$/.exec(pathname);

  if (match) {
    if (req.method !== 'PATCH') {
      return json(res, 405, { error: 'Method not allowed.' }, send);
    }

    try {
      const user = await getCurrentUserFromRequest(req);

      if (!user) return authError();

      if (!hasRequiredAccess(user, ['admin', 'super_admin'])) {
        return json(res, 403, {
          error: 'Access denied.'
        }, send);
      }

      const body = await readBody(req);

      const updatedUsers = await updateUserAdmin(
        match[1],
        { [match[2]]: body[match[2]] }
      );

      return json(res, 200, {
        users: updatedUsers
      }, send);

    } catch (error) {
      return json(res, error.status || 500, {
        error: error.message
      }, send);
    }
  }

  // ADMIN DASHBOARD SUMMARY
  if (pathname === '/api/admin/summary') {
    if (req.method !== 'GET') {
      return json(res, 405, { error: 'Method not allowed.' }, send);
    }

    try {
      const user = await getCurrentUserFromRequest(req);

      if (!user) return authError();

      if (!hasRequiredAccess(user, ['admin', 'super_admin'])) {
        return json(res, 403, {
          error: 'Access denied.'
        }, send);
      }

      const summary = await buildAdminSummary();

      return json(res, 200, { summary }, send);

    } catch (error) {
      return json(res, error.status || 500, {
        error: error.message
      }, send);
    }
  }

  return json(res, 404, {
    error: 'Unknown admin route.'
  }, send);
}
