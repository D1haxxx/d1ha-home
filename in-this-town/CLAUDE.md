# In This Town Studio agent API

Read `AGENT_API.md` before using this studio's upload API. Follow the parent repository's `AGENTS.md` where present.

- Use `node scripts/studio-agent.js status`, `analytics`, `scheduled`, `slots`, or `upload` from this folder.
- The user configures the helper once using `node scripts/studio-agent.js configure`. Do not read, display, commit, or copy its private credential file into the project.
- Get the owner's approval for the particular file, title, description, tags, audience setting, and publication time before uploading. A general request to connect the API does not authorize publishing a video.
- Use `--approved` only for an approved upload. Upload privately by default. Include `--publish-at` only for a specifically approved future public release, using an explicit timezone offset.
- Use `--auto-schedule` only when the owner approves automatic public scheduling for the specific files. It starts tomorrow: six four-hour slots, then two-hour gaps, up to twelve a day. Check `status` for remaining key allowance and `slots` for the preview. An allowance does not itself authorize publishing.
- Return the video URL and ask the owner to check it in YouTube Studio. If the result is uncertain, inspect YouTube Studio before retrying; do not blindly upload duplicates.
- Use the studio key only with the configured studio origin. Do not send it to Anthropic, Google, or another host.
