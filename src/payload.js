/**
 * Payload normalization and embed builders compatible with Discord and LonelyCord webhooks.
 */

const EVENT_COLORS = {
  info: 0x3b82f6,
  success: 0x22c55e,
  warning: 0xf59e0b,
  error: 0xef4444,
  moderation: 0xa855f7,
};

/**
 * Validates that a URL uses http or https and fits within maxLength.
 * Returns an empty string when invalid.
 */
export function safeHttpUrl(rawUrl, maxLength = 500) {
  const value = String(rawUrl || '').trim();
  if (!value || value.length > maxLength) return '';
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

/**
 * Normalizes a single embed object to Discord / LonelyCord webhook limits.
 */
export function normalizeEmbed(embed) {
  if (!embed || typeof embed !== 'object') return null;

  const title = String(embed.title || '').trim().slice(0, 256);
  const description = String(embed.description || '').trim().slice(0, 4000);
  const rawColor = Number(embed.color);
  const color = Number.isFinite(rawColor) ? Math.trunc(rawColor) : undefined;

  const fields = Array.isArray(embed.fields)
    ? embed.fields
        .slice(0, 25)
        .map((field) => ({
          name: String(field?.name || '').trim().slice(0, 256) || 'Field',
          value: String(field?.value || '').trim().slice(0, 1024) || '-',
          inline: Boolean(field?.inline),
        }))
    : [];

  const thumbnailUrl = safeHttpUrl(embed?.thumbnail?.url || embed?.thumbnailUrl || '');
  const imageUrl = safeHttpUrl(embed?.image?.url || embed?.imageUrl || '');
  const footerText = String(embed?.footer?.text || embed?.footerText || '').trim().slice(0, 512);
  const timestamp = String(embed?.timestamp || '').trim().slice(0, 64);

  if (!title && !description && fields.length === 0 && !imageUrl) {
    return null;
  }

  const normalized = {};
  if (title) normalized.title = title;
  if (description) normalized.description = description;
  if (color !== undefined) normalized.color = color;
  if (fields.length > 0) normalized.fields = fields;
  if (thumbnailUrl) normalized.thumbnail = { url: thumbnailUrl };
  if (imageUrl) normalized.image = { url: imageUrl };
  if (footerText) normalized.footer = { text: footerText };
  if (timestamp) normalized.timestamp = timestamp;

  return normalized;
}

/**
 * Normalizes a raw webhook payload (content, username, avatar_url, embeds).
 * Throws an Error with statusCode=400 if both content and embeds are empty.
 */
export function normalizeWebhookPayload(body) {
  if (!body || typeof body !== 'object') {
    const err = new Error('Request body must be a JSON object.');
    err.statusCode = 400;
    throw err;
  }

  const embeds = Array.isArray(body.embeds)
    ? body.embeds.slice(0, 10).map(normalizeEmbed).filter(Boolean)
    : [];

  const content = String(body.content || '').trim().slice(0, 4000);
  if (!content && embeds.length === 0) {
    const err = new Error('Empty payload: provide "content" or at least one valid embed.');
    err.statusCode = 400;
    throw err;
  }

  const username = String(body.username || '').trim().slice(0, 60);
  const avatarUrl = safeHttpUrl(body.avatar_url || body.avatarUrl || '');

  const payload = { embeds };
  if (content) payload.content = content;
  if (username) payload.username = username;
  if (avatarUrl) payload.avatar_url = avatarUrl;

  return payload;
}

/**
 * Converts a structured Roblox Studio game event into a normalized webhook payload.
 */
export function buildRobloxEventPayload(event) {
  if (!event || typeof event !== 'object') {
    const err = new Error('Event body must be a JSON object.');
    err.statusCode = 400;
    throw err;
  }

  const eventType = String(event.eventType || 'info').toLowerCase();
  const color = EVENT_COLORS[eventType] ?? EVENT_COLORS.info;
  const title = String(event.title || `Roblox Event (${eventType})`).trim().slice(0, 256);
  const description = String(event.message || event.description || '').trim().slice(0, 4000);

  const fields = [];
  if (event.placeId !== undefined && event.placeId !== null && String(event.placeId).trim()) {
    fields.push({ name: 'PlaceId', value: String(event.placeId).trim().slice(0, 64), inline: true });
  }
  if (event.jobId) {
    fields.push({ name: 'Server JobId', value: String(event.jobId).trim().slice(0, 128), inline: true });
  }
  if (event.player && typeof event.player === 'object') {
    const playerLabel = event.player.userId
      ? `${event.player.name || 'Unknown'} (${event.player.userId})`
      : String(event.player.name || 'Unknown');
    fields.push({ name: 'Player', value: playerLabel.slice(0, 256), inline: true });
  }

  if (Array.isArray(event.fields)) {
    for (const extra of event.fields.slice(0, 20)) {
      if (extra?.name && extra?.value !== undefined) {
        fields.push({
          name: String(extra.name).slice(0, 256),
          value: String(extra.value).slice(0, 1024),
          inline: Boolean(extra.inline),
        });
      }
    }
  }

  return normalizeWebhookPayload({
    username: event.username || 'Roblox Studio Relay',
    avatar_url: event.avatar_url || event.avatarUrl || '',
    embeds: [
      {
        title,
        description,
        color,
        fields,
        footer: { text: `Event: ${eventType}` },
        timestamp: new Date().toISOString(),
      },
    ],
  });
}
