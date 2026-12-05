import http from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildRobloxEventPayload, normalizeWebhookPayload } from './payload.js';
import { createRateLimiter } from './rate-limit.js';

function timingSafeMatch(a, b) {
  const ha = createHash('sha256').update(String(a || '')).digest();
  const hb = createHash('sha256').update(String(b || '')).digest();
  return timingSafeEqual(ha, hb);
}

function sendJson(res, statusCode, body) {
  const data = JSON.stringify(body);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(data),
  });
  res.end(data);
}

function readJsonBody(req, maxBytes = 65_536) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        const err = new Error('Payload too large.');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        const err = new Error('Invalid JSON body.');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

/**
 * Creates the relay HTTP server. Options can be injected for testing.
 */
export function createRelayServer({
  apiKey = process.env.RELAY_API_KEY || '',
  targetWebhookUrl = process.env.TARGET_WEBHOOK_URL || '',
  rateLimitMax = Number(process.env.RATE_LIMIT_MAX || 30),
  rateLimitWindowMs = Number(process.env.RATE_LIMIT_WINDOW_MS || 60_000),
  forwardFn = null,
} = {}) {
  const checkLimit = createRateLimiter({
    maxRequests: rateLimitMax,
    windowMs: rateLimitWindowMs,
  });

  const forward =
    forwardFn ||
    (async (payload) => {
      if (!targetWebhookUrl) {
        const err = new Error('TARGET_WEBHOOK_URL is not configured.');
        err.statusCode = 500;
        throw err;
      }
      const response = await fetch(targetWebhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        const err = new Error(`Upstream webhook returned HTTP ${response.status}.`);
        err.statusCode = 502;
        throw err;
      }
      return { status: response.status };
    });

  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(res, 200, {
        ok: true,
        service: 'lonelycord-roblox-relay',
        configured: Boolean(apiKey && targetWebhookUrl),
      });
    }

    if (req.method !== 'POST' || !['/api/roblox/webhook', '/api/roblox/event'].includes(url.pathname)) {
      return sendJson(res, 404, { error: 'Not found.' });
    }

    if (!apiKey) {
      return sendJson(res, 500, { error: 'RELAY_API_KEY is not configured.' });
    }

    const providedKey = req.headers['x-relay-key'];
    if (!providedKey || !timingSafeMatch(providedKey, apiKey)) {
      return sendJson(res, 401, { error: 'Unauthorized.' });
    }

    const rateKey = String(req.headers['roblox-id'] || req.socket.remoteAddress || 'roblox');
    const limit = checkLimit(rateKey);
    if (!limit.allowed) {
      res.setHeader('retry-after', Math.ceil(limit.retryAfterMs / 1000));
      return sendJson(res, 429, { error: 'Rate limit exceeded.', retryAfterMs: limit.retryAfterMs });
    }

    try {
      const body = await readJsonBody(req);
      const normalized =
        url.pathname === '/api/roblox/event'
          ? buildRobloxEventPayload(body)
          : normalizeWebhookPayload(body);

      const upstream = await forward(normalized);
      return sendJson(res, 200, { ok: true, upstreamStatus: upstream.status });
    } catch (err) {
      const statusCode = err?.statusCode || 500;
      return sendJson(res, statusCode, { error: err?.message || 'Internal error.' });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3080);
  const server = createRelayServer();
  server.listen(port, () => {
    console.log(`lonelycord-roblox-relay listening on http://127.0.0.1:${port}`);
  });
}
