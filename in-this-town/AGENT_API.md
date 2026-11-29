# Claude Code: connect with one private studio key

The studio now exposes a private-key API for Claude Code. The key is issued by **In This Town Studio**, not Google or Anthropic. You do not need an Anthropic API key for Claude Code to call this API.

## One-time setup

1. In https://town.d1ha.com, sign in as the administrator and finish **Settings → Connect YouTube**. Choose the channel you own and review Google's permissions. The studio retains the Google refresh token on the server. A studio API key cannot replace this Google authorization. Google Testing-mode authorizations may require reconnection later.
2. In **Settings → Claude Code private API key**, choose a name and click **Create Claude Code key**. Copy the `itt_live_…` value immediately. The server stores its hash and cannot show the complete key again. Revoke unused keys from the same page.
3. Open PowerShell in this project folder and run:

```powershell
node scripts/studio-agent.js configure
```

Paste the studio key into the hidden terminal prompt. The helper first checks the key, then stores it under your user profile at `.in-this-town/credentials.json`, outside the project repository. Do not commit or share that file. The helper also accepts `ITT_API_KEY` and `ITT_BASE_URL` environment variables for existing private credential-management workflows.

4. Confirm the connection:

```powershell
node scripts/studio-agent.js status
```

`youtubeConnected: true` means the studio has a channel authorization saved. If Google has expired or revoked it, the next YouTube operation will ask you to reconnect.

## Ask Claude Code to upload a video

Tell Claude Code which MP4 file to use and approve its title, description, tags, audience setting, and whether it should remain private or have a future public release time. Claude should use the helper; it should not read or print the stored credentials.

Private upload, after the owner's approval:

```powershell
node scripts/studio-agent.js upload "C:/Videos/clip.mp4" --title "Approved title" --description "Approved description" --tags "roblox,shorts" --made-for-kids false --approved
```

The command returns the YouTube video ID and URL. Without a publication time, the video stays **private** for review in YouTube Studio. Use the correct `--made-for-kids` value for the video.

To schedule a public release, include an explicitly approved future time and timezone offset:

```powershell
node scripts/studio-agent.js upload "C:/Videos/clip.mp4" --title "Approved title" --made-for-kids false --publish-at "2026-12-01T17:30:00+02:00" --approved
```

The example uses Cyprus winter time. Cyprus summer time uses `+03:00`. YouTube receives the video as private with `publishAt` set. Confirm processing and the schedule in YouTube Studio. No real videos were uploaded during development tests.

Read reports and schedules:

```powershell
node scripts/studio-agent.js analytics --days 28
node scripts/studio-agent.js scheduled
```

The helper streams the file from disk, supports files up to the server's 1 GB limit, and never prints the key. Temporary server-side upload files are removed after each attempt. If an upload cannot be confirmed, check YouTube Studio before retrying to avoid duplicate uploads.

## HTTP API

Base URL: `https://town.d1ha.com`.

Send `Authorization: Bearer <studio-private-key>` over HTTPS. Keys in query strings and website login tokens are not accepted on these agent endpoints. Agent keys cannot manage users, mint more keys, disconnect Google, or retrieve Google credentials.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/agent/status` | Check the private key and channel authorization state |
| GET | `/api/agent/analytics?days=28` | Read 7, 28, or 90 days of channel Analytics |
| GET | `/api/agent/scheduled` | Read uploads with a scheduled publication time |
| POST | `/api/agent/upload` | Upload an approved MP4, privately by default |

The upload request is `multipart/form-data` with:

| Field | Requirement |
| --- | --- |
| `video` | Required MP4 file |
| `title` | Required, up to 100 characters |
| `approved` | Required string `true`, after the owner approves this particular upload |
| `description` | Optional, up to 5,000 characters |
| `tags` | Optional comma-separated tags |
| `madeForKids` | `true` or `false`; defaults to `false` |
| `scheduledAt` | Optional future ISO date/time containing `Z` or an explicit timezone offset |
| `privacyStatus` | Optional; only `private` is supported. Supply `scheduledAt` for a scheduled public release. |

Success returns HTTP `201` with `videoId`, `url`, `status` (`uploaded` or `scheduled`), `privacyStatus`, and `publishAt` (`null` for an unscheduled private upload). `401` means a missing/revoked studio key or missing/expired Google connection; read the response's `error` message. `403` on upload means the owner-approval field is missing. Private uploads appear in YouTube Studio; the app's Schedule page lists scheduled releases.

The API is ready to use with Claude Code's ordinary terminal tools. It is not a remote MCP connector for the Claude website.
