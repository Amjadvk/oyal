# Oyal — project guide for Claude

> **Keep this file current.** Whenever you ship a change, update the relevant section (and "Open threads").
> This is the handoff record between sessions and between Claude accounts. The folder is not a git repo.

Oyal is a **single-user** fat-loss cutting PWA for the owner (overweight, currently cutting). Live at
**https://oyal.amjadk.workers.dev** (passcode-protected). It covers training that adapts and rolls over, very
low-friction food logging with AI photo scans, weight trend, Apple Health import, an AI coach, and gamification.

Stack: Vite + React 19 + TypeScript + Tailwind v4 (`@theme` tokens) + `motion/react` + `@phosphor-icons/react`
on the client; Cloudflare Worker (Hono) + D1 (`oyal-db`) + Workers AI on the server. `README.md` is untouched
Vite boilerplate, so ignore it.

## Commands

| What | Command |
|---|---|
| Local full stack (worker + built assets, port 8787) | `npx wrangler dev --port 8787` (the `oyal` entry in `.claude/launch.json`; run `npm run build` first) |
| Vite only (5173) | `oyal-vite` entry in `.claude/launch.json` |
| Typecheck + build | `npm run build` (runs `tsc -b && vite build`) |
| Deploy | `npm run deploy` or `npm run build && npx wrangler deploy` |
| D1 migrations | `npm run db:migrate` |
| Health Shortcut file | `npm run shortcut` |

`relay/` is a **separate Worker** (`oyal-relay`, own `relay/wrangler.jsonc`, secret `RELAY_SECRET`) that proxies
AI-provider calls from a US location. Deploy it separately from inside `relay/`.

### Deploy checklist (not obvious from the code)
1. **Bump the cache name in `public/sw.js` on every deploy** (`const CACHE = 'oyal-vNN'`, currently `oyal-v29`).
   Otherwise phones keep the old shell.
2. The user must **close and reopen** the installed PWA to pick up a deploy. The shell is network-first, so a fresh launch
   already runs the new build. `main.tsx` does **not** reload on `controllerchange` during the first 15 s (that reload
   flashed the app and replayed the splash on the first open after every deploy); a long-open page reloads once it's hidden.
   Icons are linked with `?v=NN` (index.html + manifest); bump it when the icon art changes.
3. Changes to `apple-mobile-web-app-status-bar-style` or manifest colors only apply after the user **removes and
   re-adds** the home-screen app. iOS stores these at install time.

## Architecture map

**Worker (`worker/`)**
- `index.ts`: Hono app under `/api`.
  - **Auth:** `/auth/status|setup|login|logout`. Passcode → session token. Everything else requires auth.
  - **Data:** `/bootstrap`, `/doc/:key` (JSON docs in `meta`), `/workouts/:id`, `/foods/:id`, `/weights/:date`, `/daily/:date`.
  - **Health:** `/health/*`. The Shortcut is served **only** via authenticated `/api/health/shortcut`.
  - **AI:** `/ai/config|models|test|food|chat|insight|brief|suggest|transcribe|workout-parse|next-workout`.
  - **Other:** `/export` (strips secrets) and a daily cron (`30 21 * * *`) that deletes meal photos older than 7 days.
- `ai.ts`: multi-provider AI.
  - **Providers:** Cloudflare built-in, Gemini, OpenAI, Anthropic, OpenRouter, Groq. Provider keys live in D1 `meta` (key `ai`), never in code.
  - **Gemini:** default `gemini-3.5-flash-lite`, fallbacks `gemini-3.5-flash`, `gemini-3.1-flash-lite`, 20 s per model.
    **Gemini 3+ must not be sent `temperature`** (the `modern` regex). `gemini-3.8-flash` timed out on the free tier,
    so don't switch back.
  - **Relay and fallback:** calls to `generativelanguage.googleapis.com`, OpenAI, Anthropic, OpenRouter and Groq go through the relay when
    `RELAY_URL` + `RELAY_SECRET` are set. `completeWithFallback` falls back to Cloudflare Llama.
- **Coach prompts:** a shared `HONESTY` const in `index.ts` is injected into the `/ai/chat`, `/ai/insight` and `/ai/brief` system
  prompts. Answers must be blunt and evidence-based, and must **not change when the user rephrases**. Keep it.
- **D1 tables** (`migrations/0001_init.sql`): `meta`, `sessions`, `workouts`, `foods`, `weights`, `daily`.
  **To reset the passcode, delete the `passcode` row from `meta`.**

**Client (`src/`)**
- `lib/store.ts`: in-memory store plus a localStorage cache (`oyal.cache.v1`). Writes queue in an outbox (`oyal.outbox`, `lib/api.ts`) and sync to D1. The token is in `oyal.token`.
- `lib/derived.ts`: `derive()` (targets, trend, totals, `game`) and `aiContext()`, which builds the text the AI sees. It includes **local time + weekday** so late-night questions are judged correctly.
- `lib/game.ts`: derives today's quests from history (nothing stored). **Since 2026-12-17 only the daily goals are shown**
  (`DailyGoals` in `components/Game.tsx`: meals, protein, water, move, steps; weigh is hidden because weighing lives on Body).
  XP, levels, badges, the Achievements section and the level-up/badge celebration modals were **removed at the owner's
  request** ("too much gamification, cluttered"). `game.ts` still computes levels/badges internally; nothing renders them.
  Don't bring them back. When the last goal of the day closes, Oyo plays `excited`.
- `lib/theme.ts`: theme preference (see Dark mode).
- `screens/`: `Today`, `Train`, `Fuel`, `Body`, `Onboarding`, `Lock`. Sheets and widgets live in `components/`.
- `App.tsx` mounts the sheets, `CameraScreen` and `Celebrations`. `openScan('camera')` opens the custom camera.

## Design system rules

- **Tokens** are all in `src/index.css`. The `@theme` block holds light values; `:root[data-theme='dark']` overrides them for dark.
  - **Palette refresh 2026-12-17 (`oyal-v25`)**: moved from violet to a periwinkle brand that matches Oyo's sky → lilac →
    pink, with cool-tinted greys and a very faint sky/pink wash at the top of the page (`--page-glow-a/b`). Previous values
    are in `backups/pre-companion-2026-12-17.tgz`.
  - **Surfaces:** `bg` #f1f2f8 (cool grouped grey), `card` white, `card2` #f1f2f8 (wells inside cards), `card3`, `line`.
    Dark is cool near-black: `bg` #0b0c12, `card` #1a1b23, `card2` #24252f.
  - **Ink and brand:** `ink` #111320 / `ink2-4`, brand #5b6bff (`brand2` #4351e8; dark #8794ff / #a7b0ff).
  - **Coupled brand colours outside `index.css`:** splash gradient + `html.splashing` + theme-color meta in `index.html`
    (#4f5cf0), manifest `background_color`, `BG` in `lib/theme.ts`, `CONFETTI` in `Game.tsx`, `.coach-glow`.
  - **Primary buttons and selected states are solid ink** (`bg-ink text-on-ink`), not brand gradients. Brand is for accents.
  - **Accents:** ember, amber (+`amber-ink` for text), mint, sky, rose, each with a `*-soft` tint.
  - **Macros:** protein = brand, carbs = amber, fat = rose, fiber = mint, water = sky.
- **Never hardcode hex colors in components.**
  - Use tokens. For raised chips or buttons on cards, use `bg-surface`, not `bg-white`.
  - On ink-filled pills, use `text-on-ink`, not `text-white`.
  - For scrims, use `bg-[var(--scrim)]`.
  - Pastel fills use `--fill-*` variables (now flat solids, no gradients) (`--fill-level|rest|water|steps|scan|ideas|hero|avatar|photo`). **Every new `--fill-*` needs a light AND a dark value.**
  - Exceptions where white is intentional: toggle and slider knobs, icons on brand gradients, and the camera UI (always dark).
- **Typography:** Satoshi variable (`public/fonts`), iOS-standard sizes, body 16px. Use the utility classes:
  `t-large` 32, `t-title` 22, `t-headline` 17/600, `t-body` 17, `t-callout` 16, `t-sub` 15, `t-foot` 13, `t-cap` 12, `t-metric` 40.
  **Nothing below 12px.** Big hero numbers are 48px. No ultra-bold display type.
- **Cards** are white on the grey page with a near-invisible shadow (iOS grouped style). `.tint` no longer adds a coloured
  shadow, and `.grain` is off. Separation comes from **tone, not outlines**.
- **Sheets** are white. Inside `[role='dialog']`, `.card` becomes `card2` grey and a nested `.bg-card2` becomes `surface`
  (rule in `index.css`), so the same components read correctly on a white sheet.
- **Less text (the 2026-11-27 revamp brief):** one label + one number per card, no explainer sentences, short chips instead
  of reasons. The owner asked for a clean, Mobbin-grade UI with standard font sizes and minimal copy. Don't re-add helper paragraphs.
- **Shared pieces:** `CardLabel` (tinted icon + label, exported from `Today.tsx`), `DailyGoals` (`Game.tsx`), `Insights`
  (`components/Insights.tsx`, now on the Body tab, not Today).
- **The user explicitly rejected these, so don't retry them:**
  - Glossy gradient hairline strokes on cards ("not fitting").
  - Flat 1px tinted borders ("old school").
  - Ultra-bold fonts and generic "AI slop" styling.
  - Photo illustrations (use the mascot instead).
  - The old orange mascot as a cute/soft 2D drawing. (The 3D jelly blob companion was explicitly requested on 2026-12-17; that is different.)
- **Card actions:** in tight spots like carousel slides, use text buttons (brand text + arrow). Filled buttons are fine on
  full-size cards.
- **Companion placement:** live 3D Oyo in the Today header, the coach page and the scan progress spot; the SVG still in
  the Settings avatar, empty states, onboarding, lock screen and splash. Not inside regular data cards.

### Dark mode
- `lib/theme.ts` stores the preference in localStorage `oyal.theme`: `system` (the default, stored as no key), `light` or `dark`.
  It sets `<html data-theme>` and the `theme-color` meta. `system` follows `prefers-color-scheme`, which also covers
  iOS's automatic sunset switch.
- The inline `<script>` in `index.html` resolves the theme **before first paint**, so dark mode never flashes light.
- Settings → **Appearance** has a segmented Auto / Light / Dark control (`ThemePicker` in `components/Settings.tsx`).

### Splash
- The splash is inline in `index.html` (`#splash`, CSS-only, so it paints before JS).
  - **Look:** periwinkle gradient, rays, the happy Oyo SVG dropping in, the "Oyal" wordmark and the tagline "Let's get after it".
  - **Timing:** `main.tsx` holds it about 1.8 s (0.4 s with reduced motion), then fades it out.
- While it shows, `<html class="splashing">` paints the page and status-bar area periwinkle (#4f5cf0). When it ends,
  `applyTheme()` restores the theme-color. The manifest `background_color` is `#4F5CF0`.
- **iOS status bar:** keep `apple-mobile-web-app-status-bar-style` = `default`. `black-translucent` caused a blur band under
  the status bar on iOS 26.
  The status bar is painted in `theme-color` (= `--color-bg`), so the page background starts with a plain-bg band that fades
  out over 110 px before the sky/pink wash (`body` in `index.css`). Without it there was a hard seam under the status bar.

## Companion ("Oyo") — 3D jelly blob (since 2026-12-17)
- **The owner asked for this on 2026-12-17** and it replaced the old orange flame-tuft mascot everywhere. The old webp poses are
  still in `public/oyo/` (unused) and in `backups/pre-companion-2026-12-17.tgz`.
- **Look:** a puffy five-lobed cloud, sky blue on top fading to candy pink, two big eyes and a small mouth.
  **Owner feedback 2026-12-17 (applied in `oyal-v26`):** the gradient must be one soft, seamless blend (no bands, no hard
  specular spot), with a fine grain on the surface, and both pupils must look the same way. The shader uses a smoothstep +
  quadratic-Bezier blend over the full height, one broad soft sheen and screen-space grain; `Still.tsx` samples the same
  curve into gradient stops and adds an `feTurbulence` grain. **Grain was too strong; since `oyal-v28` it is subtle**
  (shader amplitude 0.028, SVG grain opacity 0.28). Don't raise it again. Eye groups are only angled `x * 0.3` and the pupils/shine
  are compensated so they line up from the front; mood eye-tilt rotates only the whites.
  **Mouth (`oyal-v27`):** `mouthCurves()` in `moods.ts` (shared by 3D and SVG) builds the mouth from two cubics that get
  rounder as it opens (a soft "D" laugh with the tongue inside, an "O" when surprised). The 3D mouth/tongue render with
  `depthTest: false`, because the wobbling body used to bury half of the mouth during tap reactions (owner: "broken laugh").
  **Tap sound:** `sfx.oyo(mood)` in `lib/sound.ts`: a jelly squish plus a "bwip" (happy), a giggle (excited) or a "boing"
  (surprised). It respects the Sounds toggle. It squishes, jiggles,
  blinks, glances around, follows the pointer and changes shape slightly with mood.
- **Code (`src/companion/`):**
  - `moods.ts`: `Mood` (idle, happy, excited, thinking, concerned, sad, surprised, sleepy, listening, talking), `FACES`
    (mouth curve, eye openness, gaze, tilt, eye tilt, squint, bob, lobe depth, blush), silhouette (`lobeShape`, `LOBE_AMP`),
    `EYE` geometry and `BODY` colours. Shared by 3D and SVG so they always match.
  - `engine.ts`: three.js singleton (lazy-loaded, ~143 KB gz chunk). **One WebGL canvas** that moves between hosts (newest host
    wins, returns to the previous one when it unmounts). Pauses when hidden/off-screen, DPR ≤ 2, honours reduced motion,
    falls back to the SVG still on context loss. Tapping it plays a random happy/excited/surprised reaction.
  - `Companion.tsx`: `<Companion mood onTap className />` host. Shows `OyoStill` until three.js is ready.
  - `Still.tsx`: `<OyoStill mood size shadow />` flat SVG version for static spots.
  - `bus.ts`: `react(mood, ms)` triggers a reaction from anywhere without importing three. Wired in `lib/store.ts`:
    new meal → happy, finished workout → excited, meal deleted → surprised, weigh-in down → happy / up >0.4 kg → concerned,
    water added → happy. Resting mood is sleepy 23:00–06:00.
- **Where it lives:** Today header (tap → coach), the coach page (full screen,
  companion in the top ~28dvh, moods: listening while typing, thinking while waiting, talking for a time proportional to the
  reply, then happy or concerned if the reply pushes back), the scan analyzing/saved/error spot in `FoodEditor`.
  `components/Oyo.tsx` (`Oyo pose=…`, `OyoAvatar`) now renders `OyoStill`, mapping old pose names to moods.
- **Splash and icons:** the splash in `index.html` is an inline SVG of the still (rendered from `Still.tsx`). PWA icons were
  rasterized from the same SVG with `/opt/homebrew/bin/rsvg-convert` (lilac-white background). To regenerate: bundle a tiny
  `renderToStaticMarkup(<OyoStill/>)` script with esbuild (`NODE_PATH=node_modules`), then `rsvg-convert`.
- **Image generation (if ever needed again):** Runway MCP only. **NEVER use the Magnific MCP. It is the user's company account.**
- **Service worker:** `sw.js` precaches the fonts and icon; serves `/assets/`, `/img/`, `/oyo/` and `/fonts/` cache-first.

## Behaviors already built (don't "fix" them back)
- **Today (decluttered 2026-12-17):** header = date + "Today" and the live companion (tap → coach). **No Settings button on
  Today** (owner: a gear on the welcome header looked unfinished). Settings opens from the round initial button next to
  "Weigh in" on the **Body** tab header.
  Cards: Calories (always first) → Monthly brief (only when fresh) → one-line workout row → Daily goals → Water + Steps.
  The workout row jumps above Calories within ±2 h of the user's usual workout hour (median start of the last 20 sessions,
  18:00 default) when not yet trained. **Removed on purpose:** weigh-in card (weighing is on Body), "This week" strip,
  level card, the multi-slide insight carousel, the full FlexCard on Today. Water/steps were kept (offered to remove).
- **Workout row** (`TrainingCard` in `Today.tsx`): icon + small label (Today / In progress · n/m sets / Done / Rest day) +
  workout name + one pill (Start / Resume / Log) or a chevron to Train. Apple Health nudge shows under it only when detected.
- **FlexCard** (Train tab only now): expands with "N more" and collapses with "Show less". A short chip (`Rested Nd`,
  `AI plan`, `Recovery`) is the only "reason"; the why sentence, AI tip and pattern line were removed (owner: no sloppy
  explainer text). `lib/flex.ts` falls back to the last 12 sessions when nothing was logged in the last 42 days (without it
  the app white-screened). Plan mode's session `focus` line and cardio note were removed too.
- **Monthly brief** (`SmartCard.tsx`): one AI brief every 30 days (`EVERY_MS`), shown on Today for 3 days (`SHOW_MS`) or
  until dismissed (`hidden`). Only briefs with `monthly: true` count; older daily briefs get replaced. The client passes a
  30-day summary (`monthSummary`: weight start→end, food days + avg kcal vs target, workouts, steps) in `signals` because
  `aiContext()` only covers 7 days. Worker prompt in `/ai/brief` asks for a monthly check-in.
- **Coach:** the chat clears when reopened after 15 idle minutes (`STALE_MS`).
- **Food scan flow** (`FoodEditor`): compose → analyzing → result → saved, with the scan animation, confetti and the live
  companion (thinking / excited / sad). The custom camera (`Camera.tsx`) has a circle guide, torch, gallery/type, recent
  meals and a native camera fallback.
  - **Camera note (optional):** the top pill "Add note" opens a text field; the hint travels with the shot or gallery pick
    (`scanHint` ref in `App.tsx`, cleared whenever the camera/library opens) and is sent as `note` to `/ai/food`.
  - **Item count:** `FoodItem.count` (pieces, e.g. 3 eggs; macros are for all of them). Shown as `3×` in the list and tags;
    the item editor has a Pieces stepper. `scaleItem` scales it with servings; shown only when it's a whole number > 1.
  - **Tags on the photo:** `FoodItem.pos` = item centre `[x, y]` as fractions. The worker accepts 0–1, and rescales 0–100 /
    0–1000 grids. When any item has `pos`, the result shows `TaggedPhoto` (photo at its own aspect, ≤320 px tall) instead of
    the small circle; tags anchor their dot on the food and run toward the middle. Tap a tag → item editor.
  - **Make changes** (replaced Redo/Fix): one `/ai/food` call with `{ image, note, previous: {title, items (as currently
    shown, incl. manual edits)}, changes }`; the worker prompt applies all changes together and keeps untouched items.
    Also used in edit mode (with the saved thumb) and from the item editor's "Ask AI" field (`"<item>: <text>"`).
    Confirm is hidden while the change box is open.
- **Voice input:** transcripts appear in the text box for review before sending.
- **Camera/mic permission** (`lib/media.ts`): streams are *parked* (tracks disabled, not stopped) for 30 min after closing and
  reused, because iOS home-screen apps re-prompt on every `getUserMedia`. Don't go back to stopping tracks on close.
  After a force-quit iOS will still ask once; that's WebKit and can't be avoided from the web.
- **Camera viewfinder** is sized to the stream's own aspect ratio (4:3 requested), not `object-cover` full-screen, which
  cropped it into a close-up. The **0.5× / 1×** switch uses the "Back Ultra Wide Camera" device when present, or `zoom` < 1
  on phones that expose it. The choice is remembered in localStorage `oyal.cam.lens`.
- **Insights freshness** (Body tab): regenerate when `briefFingerprint` (`lib/brief.ts`) changes; auto-refresh only once the
  user has used "Ask AI" at least once (30 min gap, 10/day). `useTick` (`SmartCard.tsx`) re-checks on an interval and on
  app foreground.
- **Avatar:** `<OyoAvatar>` in `Oyo.tsx` is the SVG still in a circle (Settings). Today and Coach use the live `<Companion>`.

## Owner's constraints
- Answers from the AI must be **honest even when unwelcome**: no sycophancy, consistent across rephrasings.
- Keep logging friction minimal. The UI should feel premium, light and pastel, with micro-interactions and sounds.
- **Do not use the owner's Gemini key for tests** (only minimal, disclosed probes when diagnosing).
- **Never print or exfiltrate secrets** (API keys, relay secret, passcode). No ToS-violating auth workarounds (e.g.
  reusing a Claude or ChatGPT subscription session).
- Use they/them for the owner in any visible text. Their display name in the app is "Amja".

## Verifying changes
- **Preview:** start the `oyal` launch config, then **unregister the service worker and clear caches** before checking, and use the mobile viewport (375×812).
- **Camera:** blocked in the preview. Fake it with a canvas `captureStream()`.
- **Local data:** local D1 holds **test data that differs from production** (e.g. 93.8 kg locally vs about 73.8 kg live). Never write test data to production.
- **Dark mode:** test with `localStorage.setItem('oyal.theme','dark')` + reload, or emulate `prefers-color-scheme`.

## Open threads / unverified
- **2026-12-17 revamp** (companion `oyal-v23`, declutter + scan features `oyal-v24`, palette `oyal-v25`, companion
  polish + copy trims + SW asset-cache guard `oyal-v26`). Backup before it:
  `backups/pre-companion-2026-12-17.tgz` (src, worker, public incl. old `oyo/` webps, index.html, CLAUDE.md).
  - **Scan AI:** UI tested in the preview with mocked responses. Against a real model (local Workers AI Llama 4 Scout):
    `count` comes back and "Make changes" kept untouched items exactly. **Not verified:** Gemini in production, and photo
    tag placement (`pos`) with any real model (local test data has no meal photos).
  - Lock screen and Onboarding now render the square SVG still where the old mascot was sized by height; not re-checked.
  - **Not tested on a real iPhone:** WebGL companion performance/battery, the shared canvas moving between hosts (Today
    header ↔ coach ↔ scan sheet), the splash SVG, the new icons (need remove + re-add of the home-screen app).
  - Monthly brief: first one generates on next open with enough data; not observed in production yet.
  - Water/steps kept on Today; offered to remove.
  - Manifest/status-bar colour changes only apply after the user removes and re-adds the home-screen app.
- **UI revamp 2026-11-27** (cache `oyal-v22`): backup `backups/src-2026-11-27.tgz`. Still not looked at after it:
  food-scan result (now reworked), QuickAdd, Coach conversation (now rebuilt).
- **Not verified on a real iPhone (older):** the 0.5× lens switch, uncropped viewfinder and permission reuse; the coloured
  status bar during the splash.
- **Offered, not done:** a subtle edge for white cards (the user said "it's fine" for now).
