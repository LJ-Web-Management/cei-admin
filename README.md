# CEI Admin

The admin panel for [cei.ictraining.us](https://cei.ictraining.us): sales, Search Console, Google Analytics, popups, homepage hero, newsletter, cold email, contact messages, templates, sending addresses, notifications, API keys, users, course builder, Linkhub, and changes sent by AI.

- **Try it:** [live demo](https://lj-web-management.github.io/cei-admin/), sign in with `admin` / `admin`. It runs in your browser with made-up data.
- **Put it online:** [docs/aws.md](docs/aws.md)
- **Connect Grok or ChatGPT:** [docs/ai-api.md](docs/ai-api.md)

## Run it here

Needs [Node](https://nodejs.org) 22.13 or newer. Download the code first, then start it from inside its folder:

```bash
git clone https://github.com/LJ-Web-Management/cei-admin.git
```

```bash
cd cei-admin && npm ci && npm start
```

Open http://localhost:8080 and sign in with `admin` / `admin`. `npm test` runs the tests and `npm run demo` serves the demo.

| Folder | What’s in it |
| --- | --- |
| `core/` | All the rules. It runs on the server and, for the demo, in the browser. |
| `server/` | Database, encryption, email, inboxes, AI, GitHub, Search Console, Course Studio. |
| `ops/` | Automatic updates for the server. |
| `web/panel/` | The panel’s pages. |
| `web/site/` | The script that shows popups and hero backgrounds on the website. |
| `demo/` | The demo’s pretend services and data. |

**This repository is public.** The Course Studio, customer data and keys must never be committed. They live in `studio/`, `data/` and `.env`, which git ignores.
