# Letting an AI change things

1. In **Users**, add a user with the role **Bot** and pick its sections.
2. Press **New token**. It’s shown once.
3. Give the AI the address and the token. `GET /api/v1/guide` describes everything it may send, so it needs no other instructions.

```
GET https://admin.ictraining.us/api/v1/guide
Authorization: Bearer cei_bot_…
```

It sends its changes together as a batch:

```json
POST /api/v1/batches
{
  "title": "Valentine’s Day",
  "note": "Why I suggest this",
  "operations": [
    { "op": "create", "resource": "heroes", "data": { "name": "Valentine’s Day", "when": "dates", "from": "02-08", "to": "02-15", "color": "#5c1230" } },
    { "op": "disable", "resource": "popups", "id": "…" },
    { "op": "create", "resource": "courses", "data": { "name": "Welder Training", "link": "https://cei.ictraining.us/training/welder/" } }
  ]
}
```

The batch waits in **AI changes**, with the current and new values side by side. You approve or reject all of it or single changes. `GET /api/v1/batches/{id}` tells the AI what you decided. A bot can never see users, API keys, sending emails or notifications.
