
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './routes/datasets.js';
import { handleAuthRoute, handleAdminRoute } from './routes/auth.js';
import { resetAuthRuntimeState } from './auth.js';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'public'
);

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

const CSP = [
  "default-src 'self'",
  "script-src 'self' https://cdnjs.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'"
].join('; ');

function send(res, status, type, body, extraHeaders = {}) {
  if (res.headersSent) return;

  res.writeHead(status, {
    'Content-Type': type,
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...extraHeaders
  });

  res.end(body);
}

async function serveStatic(req, res, pathname) {
  let decoded;

  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return send(res, 400, 'text/plain; charset=utf-8', 'Invalid URL');
  }

  const rel = decoded === '/' ? '/index.html' : decoded;
  const file = path.resolve(ROOT, `.${rel}`);

  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
    return send(res, 403, 'text/plain; charset=utf-8', 'Access denied');
  }

  try {
    const st = await stat(file);

    if (!st.isFile()) {
      return send(res, 404, 'text/plain; charset=utf-8', 'File not found');
    }

    const data = await readFile(file);

    res.writeHead(200, {
      'Content-Type':
        MIME[path.extname(file).toLowerCase()] ||
        'application/octet-stream',
      'Content-Length': data.length,
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    });

    if (req.method === 'HEAD') return res.end();

    res.end(data);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      return send(res, 404, 'text/plain; charset=utf-8', 'File not found');
    }

    console.error('Static file error:', error);
    send(res, 500, 'text/plain; charset=utf-8', 'Internal server error');
  }
}

export function createServer() {
  resetAuthRuntimeState();

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${HOST}:${PORT}`);

      if (url.pathname === '/api/health') {
        return send(
          res,
          200,
          'application/json; charset=utf-8',
          JSON.stringify({ status: 'ok' })
        );
      }

    if (url.pathname.startsWith('/api/')) {

  // Authentication API
  if (url.pathname.startsWith('/api/auth/')) {
    const result = await handleAuthRoute(
      req,
      res,
      url.pathname,
      send
    );

    if (result !== null) return result;
  }

  // Admin API
  if (url.pathname.startsWith('/api/admin/')) {
    return await handleAdminRoute(
      req,
      res,
      url.pathname,
      send
    );
  }

  // Dataset API
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(
      res,
      405,
      'text/plain; charset=utf-8',
      'Method not allowed'
    );
  }

  return await handleApi(url.pathname, res, send);
}
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return send(res, 405, 'text/plain; charset=utf-8', 'Method not allowed');
      }

      await serveStatic(req, res, url.pathname);
    } catch (error) {
      console.error('Request error:', error);

      if (!res.headersSent) {
        send(res, 500, 'text/plain; charset=utf-8', 'Internal server error');
      }
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createServer();

  server.on('error', (error) => {
    console.error('Server error:', error.message);

    if (error.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use.`);
    }
  });

  server.listen(PORT, HOST, () => {
    console.log('================================');
    console.log('   INTERACTIVE CHARTS');
    console.log('================================');
    console.log(`Server: http://${HOST}:${PORT}`);
    console.log(`Health: http://${HOST}:${PORT}/api/health`);
    console.log('Server successfully started!');
  });
}
