# lonelycord-roblox-relay

Self-hosted webhook relay and Luau `HttpService` client for **Roblox Studio game developers**, compatible with **LonelyCord** and **Discord** webhooks.

## Why this exists

Roblox game servers cannot reliably post directly to Discord webhooks (and embedding raw webhook URLs inside Luau scripts risks leaking credentials). `lonelycord-roblox-relay` sits between your Roblox game server and your destination webhook:

- **Zero external npm dependencies** — built purely on Node.js 20+ (`node:http`, `node:crypto`, `node:test`).
- **API key protection** — authenticates requests with `x-relay-key` using timing-safe comparison.
- **Per-place sliding-window rate limiting** — prevents noisy game servers from exhausting upstream webhook quotas.
- **Payload normalization & safety** — enforces embed/field limits and sanitizes URLs (`http:` / `https:` only).
- **Ready-to-use Luau client** — includes `roblox/WebhookClient.luau` for `ServerScriptService`.

## Quickstart

```bash
cp .env.example .env
# Edit .env with your RELAY_API_KEY and TARGET_WEBHOOK_URL

npm test
npm start
```

## Endpoints

- `GET /health` — returns service status and configuration state.
- `POST /api/roblox/event` — accepts structured game telemetry (`eventType`, `title`, `message`, `placeId`, `jobId`, `player`, `fields`) and formats a rich embed.
- `POST /api/roblox/webhook` — accepts standard Discord/LonelyCord webhook payloads (`content`, `username`, `avatar_url`, `embeds`).

Both `POST` endpoints require the `x-relay-key` header.

## Roblox Studio Usage (`ServerScriptService`)

Copy [`roblox/WebhookClient.luau`](roblox/WebhookClient.luau) into `ServerScriptService` and enable **Allow HTTP Requests** in Game Settings:

```lua
local WebhookClient = require(script.Parent.WebhookClient)

local relay = WebhookClient.new({
	RelayUrl = "https://your-relay-host.example.com",
	ApiKey = "your-relay-api-key",
})

relay:SendEvent({
	eventType = "error",
	title = "DataStore Save Warning",
	message = "Fallback cache used after DataStore timeout.",
})
```

## License

MIT — see [LICENSE](LICENSE).
