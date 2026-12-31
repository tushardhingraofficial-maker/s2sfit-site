# s2sfit-site - instructions for Claude

This repo is the LIVE source for pages on the S2S Fit HighLevel website (s2sfit.com).
Anything pushed to `main` goes live within ~30 seconds:
GitHub `main` -> Netlify (s2sfit-sections.netlify.app, publishes the `highlevel/` folder)
-> HighLevel pages load it through a loader snippet that is pasted once and never edited.

## Files
| Live file | What it is | HighLevel page |
|---|---|---|
| `highlevel/sections/portal.html` | S2S Transformation Portal (full app, single file) | s2sfit.com main portal page + test page transformation-portal-772077 |
| `highlevel/sections/strategy.html` | Fitness Strategy Call VSL / $500 voucher page (single file; CSS scoped under `#s2sv`). Working copy: `C:\Users\taar7\Downloads\S2S_Strategy_Call_Page.html`. Version = `data-version` on `<div id="s2sv">` | Strategy Call VSL page (loader `loaders/strategy.html`) |
| `highlevel/sections/price-guide.html` | S2S Price Guide / guided close tool (full single-file app; global CSS, dedicated full-page). Working copy: `C:\Users\taar7\Downloads\s2s-price-guide-site\index.html`. Version = `data-version` on `<html>`. Prices/discount/rewards edit live via in-app admin (Supabase `pricing_config`), no deploy. | Price Guide page (loader `loaders/price-guide.html`) |
| `highlevel/sections/coach-7k9x2m.html` | S2S Coach mobile panel (standalone installable PWA — NOT embedded via a loader; opened directly at its own URL). Working copy: `C:\Users\taar7\Downloads\S2S_Coach_Mobile.html`. Version = `data-version` on `<html>` (shown on the login screen). Unlisted/non-obvious filename on purpose — it unlocks all client data behind the admin password; keep the URL private. | none — direct URL `https://s2sfit-sections.netlify.app/sections/coach-7k9x2m.html`, Add-to-Home-Screen on a phone |
| `highlevel/sections/gym.html` | Gym-members landing page (standalone): VSL (YouTube R65EgYYnE4s), client story videos in `sections/video/`, 6 guides in `sections/free-guides/` behind email, spin wheel (prizes/odds in Supabase `dp_gym_lp_config`, edge fn `s2s-gym-lp`), goal tiles -> apply.html?goal=. Version = `data-version` on `<html>`/wrapper. Working copy: `C:\Users\taar7\Downloads\S2S_Gym_Landing\site\gym.html`. |
| `highlevel/sections/landing-page.html` | S2S Fit main landing page (full standalone HTML, not a loader-injected section). Working copy: `C:\Users\taar7\Downloads\s2sfit-landing-v1-updated_3.html`. Version = `data-version` on `<html>`. Deploy script: `deploy-landing-page.ps1`. Auto-watcher: `watch-landing-page.ps1` / `START-AUTO-DEPLOY.bat`. | Standalone page at `https://s2sfit-sections.netlify.app/sections/landing-page.html`; loader `loaders/landing-page.html` for GHL. |
| `highlevel/sections/story.html` | S2S Fit story page (standalone, single file): how it started, vision, how we work, values, ethics. Sent to leads before their call; not linked from the home page. Its first `<style>` is a copy of the styles in landing-page.html. Files: `img/story-*.jpg`, `video/story-tushar.mp4`. Version = `data-version` on `<html>`. | none - direct URL `https://s2sfit-sections.netlify.app/sections/story.html` |
| `highlevel/sections/privacy-policy.html` | S2S Fit Privacy Policy (ONE source). Standalone page AND embedded on www.s2sfit.com/privacy-policy via `loaders/privacy-policy.html` (loader injects `.s2spp` + its scoped `<style>`, skips `<style id="pp-standalone">`). Edit content inside `<div class="s2spp">` only; CSS stays scoped under `.s2spp`. Version = `data-version` on `<html>`. Also linked from the portal (Settings, sign-in). terms.html / delete-account.html sit beside it (standalone, legal.css). | www.s2sfit.com/privacy-policy (loader) + direct URL |
| `highlevel/sections/terms.html` | S2S Fit Terms & Conditions (ONE source, same pattern as privacy-policy.html: content in `<div class="s2stc">`, CSS scoped under `.s2stc`, standalone-only `<style id="tc-standalone">`). Version = `data-version` on `<html>`. | www.s2sfit.com/terms (loader `loaders/terms.html`) + direct URL |
| `highlevel/sections/delete-account.html` | Account deletion page (Apple/Google requirement). Same one-source pattern: content + form script inside `<div class="s2sda">`, CSS scoped, `<style id="da-standalone">`. Form posts to edge fn s2s-account `request`. Version = `data-version` on `<html>`. | www.s2sfit.com/delete-account (loader `loaders/delete-account.html`) + direct URL |
| `highlevel/sections/exercise-alts.json` | What a client can do instead of each library exercise (`alts`: exercise id -> [alternative id, e easier / h harder, 1 = different move], `place`: home use and what it needs, `alias`: old ids). Read by the portal's Swap sheet. Bump the portal version when it changes. Exercises added later are filled in and linked by Supabase edge fn `s2s-ex-auto` (cron `s2s-ex-auto`, table `dp_ex_auto`), which leaves `auto` on the library entry; `exAltsJoin()` adds those to this list and this list wins. | none |
| `highlevel/sections/gym-or-home.json` | What each exercise becomes when a client picks Gym or Home at the start of a workout (`home`: planned id -> `db` dumbbell and `none` no-equipment matches in order, `gym`: home-built plans, `new`: home exercises not in the library yet, ids `gh-*`). Ids and names only, never client data. The switch for clients is `GH_LIVE` in portal.html (false = off; the owner tries it with "Try gym or home" in a client preview, which never saves). Bump the portal version when it changes. | none |
| `highlevel/sections/food-sources.json` | Where each library food's numbers come from (`foods`: `name\|units` in lower case -> [type, source, link, kcal, extra]; `at` = when it was made). Read by the client Add food sheet, plan foods, tracked foods and the AI meal card (`fsrSpot` / `foodSrcAny`; an AI food only gets a source when `nutriGroundItem` used that very food's numbers, kept as `_lib`; a meal typed with an amount for every food is added up from the library by `lfMeal`, without the AI). A source shows only while the food's calories match the number here, so edit this file when a food's numbers or name change. Food names only, never client data. Bump the portal version when it changes. | none |
| `highlevel/sections/test.html` | Setup test section | test page only |

**Two chats per client** (portal.html, block `TWO CHATS PER CLIENT`): `TG2_LIVE` is the one switch for clients and coaches (true = on since Dec 30, 2026; false = off). While it is off, the owner tries it with "Try two chats" in a client preview (never sends or saves) and "Try it" in the coach Chat panel. A database lock (trigger `trg_dp_cdm_closed`, switch: dp_config `chat_two`) also stops older app versions writing in a closed one-to-one chat; to switch the feature off again, turn off both.

**New foods, a coach's check** (portal.html, block `NEW FOODS`): `NFC_LIVE` is the one switch (true = on since Dec 31, 2026; false = off: a food a client adds goes straight to everyone's list through n8n, as before). While it is off, the owner tries it with "Try it" in the ingredient library (made-up foods, never saves). When on, the client's add goes to edge fn `s2s-food-check` (table `dp_food_checks`, functions `dp_food_check_*`) and joins the list only when a coach approves it in My Day. The source is kept on the food itself (`src`, `chk`), so keep those two fields in any code that rewrites the library.

`loaders/*.html` are the snippets pasted into HighLevel. Do not change a loader unless the user
explicitly asks - changing it means the user must re-paste it in HighLevel.

## Publishing a change (do this after every change the user approves)
1. `git pull origin main` first (another session may have pushed). Always edit the file that is in
   the repo after the pull - never paste over it from a Downloads copy or from an earlier chat.
2. Edit the file in `highlevel/sections/` (see "Changing code without breaking it" below).
3. Bump the version string (portal: `APP_VERSION`; strategy page: `data-version` on `#s2sv`; price guide: `data-version` on `<html>`) (e.g. `v2026-08-04pe` -> next letter) so the user can confirm it is live.
   - **PORTAL ONLY: also write the SAME new version into `highlevel/sections/version.txt`** (one line, e.g. `2026-08-04td`) and bump `sw.js` `CACHE`. The portal reads version.txt on boot and auto-clears caches + hard-reloads any client stuck on an older build (self-heal). If version.txt lags APP_VERSION, clients won't be nudged; if it's AHEAD, every client force-reloads once — so keep it exactly equal to APP_VERSION.
4. **Run the safety checks - every time, no exceptions** (see "Safety checks" below). Both must say PASSED.
5. Commit with a clear message and `git push origin main`.
6. Verify: `https://s2sfit-sections.netlify.app/sections/<file>.html` returns 200 and contains the new version string (allow ~30-60s).
   If the old version is still live after 2 minutes, Netlify's safety gate probably refused the build - run `node tools/check.js` and fix what it says.
7. Tell the user: "Live - refresh s2sfit.com (Ctrl+Shift+R) and look for version X." Include what the checks said (below).

Never tell the user to paste code into HighLevel for these pages - that is no longer needed.
To roll back: `git revert <commit>` and push.

## Safety checks (tools/) - run before EVERY push
| Command | What it proves | Time |
|---|---|---|
| `node tools/check.js` | Every page's JavaScript parses; no CSS/JS showing as text; no `<div>`/`<style>`/`<script>` left open; no function called that no longer exists; no function name used twice or re-used as a local variable (the `ei()` crash); file not cut off; versions bumped and in step (APP_VERSION = version.txt = sw.js); version not going backwards (an old copy overwriting newer work); live config intact (API_URL, CORS header); no secret keys. Compared with what is live (`origin/main`). | ~3 s |
| `node tools/smoke.js --compare` | Runs the real portal through the HighLevel loader in **demo mode, offline, on fake clients** (nothing real is touched). Signs in as coach, opens every coach tool and every client-profile tab, signs in as a client on desktop and iPhone size and opens every section. Fails on any JavaScript error or code on screen. `--compare` does the same for the live version and lists screens whose look changed. Screenshots: `tools/.smoke/live/` vs `tools/.smoke/new/`. | ~2 min |
| `node tools/selftest.js` | Breaks a temporary copy on purpose in 15 ways (past real bugs) and confirms check.js blocks each one; `--smoke` adds 3 crashing-screen cases for smoke.js. Run after changing anything in `tools/`. | ~1 min |

- Run `check.js` for every change. Run `smoke.js --compare` for any change to `portal.html` (for `coach-7k9x2m.html`, check.js only).
- **Never push while a check says BLOCKED or FAILED.** Fix the cause. Never edit `tools/` to make a failing check pass.
- `smoke.js --compare` "screens that look different": only the screens the user asked to change should be on that list.
  Tell the user which screens changed; anything unexpected is a regression - fix it before pushing.
- `check.js` "CHECK WITH TUSHAR" lines (functions / on-page elements removed, a loader changed): list them to the user and get
  a yes unless he explicitly asked for that removal.
- `--allow-shrink` (a file got >15% smaller) and `--accept` (records current leftovers in `tools/baseline.json`) need the
  user's explicit OK first, every time.
- Netlify runs `node tools/check.js --netlify` as its build (netlify.toml). If it fails, Netlify does not publish and the
  current live version stays up. GitHub also runs both checks after each push (`.github/workflows/safety-check.yml`) and
  emails the owner if anything fails.
- Known leftover accepted on 2026-12-09: `fcWhen` is defined twice in portal.html (lines ~31835 and ~32090); the second wins.

## Changing code without breaking it
- **Smallest change that does the job.** Use targeted edits. Never rewrite or re-save the whole file from memory, and never
  reformat, re-indent, rename or "tidy" code the user did not ask about - that is how working features break silently.
- **Before changing or removing a function, find every caller** (`grep -n "name(" highlevel/sections/*.html`), including
  `onclick="..."` strings built inside JavaScript. Change the callers too, or keep the old name working.
- **New names must be new.** Before adding a function, global variable, element id or CSS class, grep that it does not
  already exist. A second `function x()` silently replaces the first everywhere.
- **CSS goes inside a `<style>` block** and new rules are scoped to the new feature's own container
  (e.g. `#md-root .row{...}`, not `.row{...}`). Never change shared selectors (`.card`, `.btn`, `.modal`, `.overlay`, `body`,
  `h1`-`h3`, inputs) unless the user asked for a site-wide look change - those restyle every screen.
- **Stored data stays backwards compatible.** Phones run old app versions for a while, and the coach app
  (`coach-7k9x2m.html`) reads the same data as the portal. Add new fields; never rename or delete existing fields or
  change their type. If a change touches data the coach app also uses, check and update the coach app too.
- **One feature per commit**, with a message saying what the user will notice. Never mix a fix with a redesign.
- If the same fix fails twice, stop and explain to the user instead of trying a third variation.
- To undo a bad release: `git revert <commit>` (bump the version again), run the checks, push.

## Rules
- The repo is PUBLIC. Never commit secrets (service-role keys, API secret keys, passwords, customer data).
  The Supabase *publishable* key already in the portal is fine.
- The portal runs inside a HighLevel page via the loader, not as its own document:
  `<title>`/`<meta>` are ignored (HighLevel page settings own them), `window` load /
  DOMContentLoaded handlers are fired by the loader, and scripts run in order.
- Netlify "Visitor access" must stay public, or every section goes blank for visitors.
