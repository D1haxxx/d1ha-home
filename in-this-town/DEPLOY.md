# In This Town: local use and town.d1ha.com

## Use it on this PC

Double-click **Start Studio.cmd** in this folder. Keep its terminal open, then visit http://127.0.0.1:5182. On first visit create your administrator account with a password of at least 12 characters. Local setup does not ask for a setup key.

Alternatively, from this folder run:

~~~powershell
npm ci
npm run init
npm run dev:full
~~~

Local data stays in data/studio.sqlite and data/videos.json. Optional provider keys belong in the ignored .env file. Restart the server after editing it.

## Your domain is already available

Use **https://town.d1ha.com** for this app. DNS was checked on 29 November 2026: town.d1ha.com resolves to your existing server. You do not need to purchase another domain.

A domain points to a server; Coolify then routes that hostname to this application. DNS resolving alone does not mean the app is deployed.

## Publish from your existing GitHub repository

The application lives in **in-this-town/** inside D1haxxx/d1ha-home. Deploy it as a separate Coolify application.

1. Unlock 1Password, run ssh -N famlab-phil in PowerShell, and approve the Phil Family Lab key. Keep that terminal open. Open http://localhost:8000. Your saved connection guide says access works from home.
2. In Coolify, create a project named In This Town, then add a PostgreSQL 17 database resource. Keep it private. Copy its **Internal URL** for DATABASE_URL. Enable daily backups to hetzner-hel1-backups and run Backup Now once.
3. Add a new application from the GitHub repository https://github.com/D1haxxx/d1ha-home, using the branch containing this folder. For a private repository, use a read-only deploy key.
4. Select Dockerfile, set **Base Directory = /in-this-town**, **Dockerfile Location = /Dockerfile**, **Ports Exposes = 8000**, and leave **Ports Mappings empty**. Use **https://town.d1ha.com** as the domain (HTTPS protocol, town.d1ha.com hostname, target port 8000 if the form separates these fields).
5. Add a persistent volume mounted at **/app/data** under Storages. This keeps video records and temporary upload storage separate from the container lifecycle. Accounts, channel credentials and scheduled-upload records use PostgreSQL. Do not copy a local SQLite database to PostgreSQL; they are separate environments.
6. Set the private runtime environment values below. Generate the three secrets with npm run init:production in the downloaded project folder. Open its ignored .env.coolify file locally and copy the values into Coolify. Never put that file in GitHub or chat.
7. In Healthcheck, choose **Container command** and set **node healthcheck.js**. It checks /api/health on port 8000 without needing curl. The image uses the same health check. Press Deploy, wait for success, then visit https://town.d1ha.com. Coolify issues the HTTPS certificate automatically once routing is configured.
8. Create the first administrator account using the private SETUP_KEY value from Coolify. Then open Settings to connect YouTube.

~~~env
NODE_ENV=production
PORT=8000
DATA_DIR=/app/data
DATABASE_URL=<PostgreSQL Internal URL; secret>
SESSION_SECRET=<generated secret>
AUTH_SECRET=<generated secret>
SETUP_KEY=<generated secret>
GOOGLE_CLIENT_ID=<Google OAuth Client ID>
GOOGLE_CLIENT_SECRET=<Google OAuth Client secret; secret>
GOOGLE_REDIRECT_URI=https://town.d1ha.com/api/youtube/callback
OPENAI_API_KEY=<optional private OpenAI API key>
OPENAI_MODEL=gpt-5-mini
ANTHROPIC_API_KEY=<optional private Anthropic API key>
~~~

Google and AI credentials can be left empty for first deployment; account setup and the site still work. Provider features show a setup message until credentials are added.

## Google / YouTube setup: exact values

Open https://console.cloud.google.com/ and create or select a project. In APIs & Services, enable **YouTube Data API v3** and **YouTube Analytics API**. In Google Auth Platform, configure Branding and Audience. While testing, add the Google account that owns your channel as a test user.

Use these values when Google asks for domains and URLs:

| Google field | Value |
| --- | --- |
| App name | In This Town Studio |
| Homepage | https://town.d1ha.com |
| Privacy policy | https://town.d1ha.com/privacy/ |
| Terms of service | https://town.d1ha.com/terms/ |
| Authorized domain | d1ha.com |
| OAuth client type | Web application |
| Authorized JavaScript origin, if requested | https://town.d1ha.com |
| Authorized redirect URI | https://town.d1ha.com/api/youtube/callback |

**Authorized domain** means the parent domain without https:// or paths. **Redirect URI** means the complete, exact URL. If Google requires proof of domain ownership, the person managing DNS can add the Google Search Console TXT record; the verified owner must also have access to this Google Cloud project.

Create the OAuth client at https://console.cloud.google.com/auth/clients. Copy its Client ID and Client secret into the corresponding Coolify runtime variables. Set GOOGLE_REDIRECT_URI exactly as above, save and redeploy. Sign into your app, open Settings, click Connect YouTube and authorize your channel.

For local testing, add http://localhost:3001/api/youtube/callback to Google's allowed redirect URIs and use that same value in the local .env. Open the local website at http://localhost:5182 when completing that flow. Keep the online callback too.

Testing-mode authorizations may expire and require reconnection. Google's verification requirements depend on the app audience and scopes; personal test use and production distribution have different requirements. Check Google Auth Platform before inviting others. No videos were uploaded while testing this project. Review each upload and check its final visibility and schedule in YouTube Studio.

## Optional AI features

The AI chat uses an OpenAI **API key** in OPENAI_API_KEY. API billing is separate from a ChatGPT subscription. Store the key in Coolify runtime secrets, then redeploy. ANTHROPIC_API_KEY is optional for Claude idea drafting. Neither key is needed just to open the app.

## Verification and limitations

Run npm run build and npm test. Tests cover account setup, setup-key enforcement, login, private API access, video records, PostgreSQL SQL execution through PGlite, and Cyprus winter/summer time conversion. PGlite runs a PostgreSQL engine in WebAssembly; it does not test the real server's network connection, credentials or backups.

The Dockerfile uses a two-stage build, an exact Node image tag, a non-root runtime user, and a database-aware health check. The production image was built on the deployment server. Coolify must use the container command above; its default HTTP probe requires curl or wget. Live Google authorization and AI requests require your credentials and were not exercised.

Reference: https://coolify.io/docs/applications/builds/dockerfile
Reference: https://coolify.io/docs/core/networking/domains
Reference: https://developers.google.com/identity/protocols/oauth2/web-server
Reference: https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification

## Channel Analytics

The Analytics tab reads channel details and video titles from YouTube Data API v3 and performance reports from YouTube Analytics API. It supports 7, 28 and 90 completed reporting days in Pacific Time. YouTube may delay reporting. The same Web application OAuth Client ID and Client secret connect both APIs; an API key alone cannot authorize the private reports or uploads.

Enable both APIs in the same Google Cloud project. Under Google Auth Platform → Data Access, add youtube.upload, youtube.readonly and yt-analytics.readonly (with the https://www.googleapis.com/auth/ prefix). Add the channel owner account as a test user when the OAuth app is in Testing. After deploying this version, choose Settings → Connect YouTube (or Reconnect YouTube) and grant the requested access. Existing authorizations may need new consent for Analytics.

Put GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Coolify → In This Town Studio → Environment Variables → Add. For each, turn Build time off and Runtime on. Keep GOOGLE_REDIRECT_URI=https://town.d1ha.com/api/youtube/callback. Save and redeploy; never paste secrets into chat. Analytics reports are administrator-only and are not retained in the database. Settings → Disconnect removes stored tokens and requests Google revocation.

Analytics API documentation: https://developers.google.com/youtube/analytics/reference/reports/query

## Claude Code private-key API

See AGENT_API.md for the complete setup and upload commands. Administrator Settings now includes key creation and revocation. The agent key is shown only once; only its SHA-256 hash is stored in the new agent_keys table. The migration creates that table idempotently on startup. Run Backup Now before deploying this schema addition. Existing accounts, Google tokens and schedules remain in their existing tables.

Claude Code uses scripts/studio-agent.js configure to store the key outside the repository, then uploads via POST /api/agent/upload. Uploads are private by default, require approved=true, and can include a future scheduledAt time for a public release. This key authenticates the agent to the studio; the channel owner must still authorize Google access once. No uploads were sent to YouTube during implementation tests.


## Upload limits and publishing slots update

Before deploying this update, run **Backup Now** for the In This Town PostgreSQL database and verify success. Startup adds the idempotent `agent_key_budgets` and `publishing_slots` tables. Existing keys remain unlimited; new keys default to six uploads. No environment or port changes are required: internal port 8000, `node healthcheck.js`, existing persistent volume and private PostgreSQL connection. The runtime image now includes `publishing-slots.js` and `src/schedule.js`.

Schedule shows seven days beginning tomorrow in Cyprus time. The upload screen supports sequential MP4 batches. Test data and provider fixtures never upload real videos. Unconfirmed provider results keep their quota/slot reservation for manual review. Queue history covers this app, not other YouTube clients.
