--!strict
-- Place this ModuleScript inside ServerScriptService.
-- Enable "Allow HTTP Requests" in Game Settings -> Security.

local HttpService = game:GetService("HttpService")

local WebhookClient = {}
WebhookClient.__index = WebhookClient

export type RelayConfig = {
	RelayUrl: string,
	ApiKey: string,
}

function WebhookClient.new(config: RelayConfig)
	assert(type(config.RelayUrl) == "string" and #config.RelayUrl > 0, "RelayUrl is required")
	assert(type(config.ApiKey) == "string" and #config.ApiKey > 0, "ApiKey is required")

	local self = setmetatable({}, WebhookClient)
	self.RelayUrl = string.gsub(config.RelayUrl, "/+$", "")
	self.ApiKey = config.ApiKey
	return self
end

function WebhookClient:_post(path: string, payload: { [string]: any }): (boolean, string?)
	local ok, encoded = pcall(function()
		return HttpService:JSONEncode(payload)
	end)
	if not ok then
		return false, "Failed to encode JSON payload"
	end

	local success, response = pcall(function()
		return HttpService:RequestAsync({
			Url = self.RelayUrl .. path,
			Method = "POST",
			Headers = {
				["Content-Type"] = "application/json",
				["x-relay-key"] = self.ApiKey,
			},
			Body = encoded,
		})
	end)

	if not success then
		return false, tostring(response)
	end
	if not response.Success then
		return false, string.format("HTTP %d: %s", response.StatusCode, tostring(response.Body))
	end
	return true, nil
end

function WebhookClient:SendEvent(eventData: {
	eventType: string?,
	title: string,
	message: string?,
	player: Player?,
	fields: { { name: string, value: string, inline: boolean? } }?,
}): (boolean, string?)
	local playerPayload = nil
	if eventData.player then
		playerPayload = {
			name = eventData.player.Name,
			userId = eventData.player.UserId,
		}
	end

	return self:_post("/api/roblox/event", {
		eventType = eventData.eventType or "info",
		title = eventData.title,
		message = eventData.message or "",
		placeId = game.PlaceId,
		jobId = game.JobId,
		player = playerPayload,
		fields = eventData.fields,
	})
end

function WebhookClient:SendRaw(payload: { [string]: any }): (boolean, string?)
	return self:_post("/api/roblox/webhook", payload)
end

return WebhookClient
