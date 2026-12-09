# s2sfit-site

HTML sections for the S2S Fit HighLevel website.

## How it works
1. Each section lives in `highlevel/sections/<name>.html`.
2. Netlify publishes the `highlevel/` folder automatically on every push to `main`.
3. HighLevel has a small loader (from `loaders/<name>.html`) pasted once per section,
   which fetches the live file - so updates never require editing HighLevel.

## Folders
- `highlevel/` - published to Netlify (sections + `_headers` for CORS/no-cache)
- `loaders/` - snippets to paste into HighLevel Custom Code elements (not published)
- `netlify.toml` - Netlify build settings

## Safety checks (run before every push)
- `node tools/check.js` - fast check of every live page (syntax, layout tags, code showing as text,
  missing functions, versions, secrets). Netlify runs it too and refuses to publish if it fails.
- `node tools/smoke.js --compare` - clicks through the portal in offline demo mode (coach panel,
  client profile, client app on desktop + iPhone) and lists screens that look different from live.
- `node tools/selftest.js` - proves the checks still catch 15 kinds of past breakage (`--smoke` adds 3 crashing-screen cases).
Details and rules: `CLAUDE.md`.
