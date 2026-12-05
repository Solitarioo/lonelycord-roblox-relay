import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRobloxEventPayload, normalizeWebhookPayload, safeHttpUrl } from '../src/payload.js';
import { createRateLimiter } from '../src/rate-limit.js';
import { createRelayServer } from '../src/server.js';

test('safeHttpUrl accepts http/https and rejects javascript/data schemes', () => {
  assert.equal(safeHttpUrl('https://example.com/icon.png'), 'https://example.com/icon.png');
  assert.equal(safeHttpUrl('javascript:alert(1)'), '');
  assert.equal(safeHttpUrl('not-a-url'), '');
});

test('normalizeWebhookPayload enforces limits and rejects empty body', () => {
  assert.throws(() => normalizeWebhookPayload({}), { statusCode: 400 });

  const normalized = normalizeWebhookPayload({
    content: '  Server started  ',
    username: '  MyGame  ',
    embeds: [{ title: 'Boot', description: 'Ready', color: 0x22c55e }],
  });

  assert.equal(normalized.content, 'Server started');
  assert.equal(normalized.username, 'MyGame');
  assert.equal(normalized.embeds.length, 1);
  assert.equal(normalized.embeds[0].title, 'Boot');
});

test('buildRobloxEventPayload formats game telemetry embeds', () => {
  const payload = buildRobloxEventPayload({
    eventType: 'error',
    title: 'DataStore Save Failed',
    message: 'Retry budget exhausted',
    placeId: 123456789,
    jobId: 'job-abc',
    player: { name: 'BuilderMan', userId: 1 },
  });

  assert.equal(payload.embeds.length, 1);
  assert.equal(payload.embeds[0].title, 'DataStore Save Failed');
  assert.equal(payload.embeds[0].color, 0xef4444);
  assert.equal(payload.embeds[0].fields.length, 3);
});

test('rate limiter blocks after maxRequests in window', () => {
  const check = createRateLimiter({ maxRequests: 2, windowMs: 1000 });
  assert.equal(check('place-1', 100).allowed, true);
  assert.equal(check('place-1', 200).allowed, true);
  const blocked = check('place-1', 300);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterMs > 0);
  assert.equal(check('place-1', 1200).allowed, true);
});

test('relay server authenticates, normalizes, forwards, and rate-limits', async () => {
  const forwarded = [];
  const server = createRelayServer({
    apiKey: 'test-secret-key',
    rateLimitMax: 2,
    rateLimitWindowMs: 60_000,
    forwardFn: async (payload) => {
      forwarded.push(payload);
      return { status: 204 };
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);

    const unauth = await fetch(`${baseUrl}/api/roblox/event`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Hello' }),
    });
    assert.equal(unauth.status, 401);

    const okRes = await fetch(`${baseUrl}/api/roblox/event`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-relay-key': 'test-secret-key',
        'roblox-id': '999',
      },
      body: JSON.stringify({
        eventType: 'moderation',
        title: 'Player Flagged',
        message: 'Suspicious speed delta',
        placeId: 999,
      }),
    });
    assert.equal(okRes.status, 200);
    assert.equal(forwarded.length, 1);
    assert.equal(forwarded[0].embeds[0].title, 'Player Flagged');

    const okRes2 = await fetch(`${baseUrl}/api/roblox/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-relay-key': 'test-secret-key',
        'roblox-id': '999',
      },
      body: JSON.stringify({ content: 'Direct webhook message' }),
    });
    assert.equal(okRes2.status, 200);

    const limited = await fetch(`${baseUrl}/api/roblox/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-relay-key': 'test-secret-key',
        'roblox-id': '999',
      },
      body: JSON.stringify({ content: 'Should be rate limited' }),
    });
    assert.equal(limited.status, 429);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
