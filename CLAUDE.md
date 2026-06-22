# Medical Intake CVI — Claude Context

## What This Is

A Tavus CVI-powered medical intake experience. React + Vite frontend with a platform-agnostic API proxy layer. Patients complete a structured intake session with a warm AI coordinator that collects demographics, symptoms, history, medications, and consent before their appointment.

## Architecture

- **Screens**: LobbyScreen → IntakeScreen → ResultsScreen, with a clinician ReportScreen reachable from ResultsScreen's "View summary" button (the app boots into LOBBY; there is no WelcomeScreen). ResultsScreen and ReportScreen both render inside the RESULTS phase.
- **FSM**: LOBBY → INTRO → COLLECTING → RESULTS (a `WELCOME` enum value exists in the type but is never rendered)
- **CVI**: `@daily-co/daily-react` provides DailyProvider, useDailyEvent, and video components
- **API proxy**: Shared handlers in `api/_lib/handlers/` contain all proxy logic. In dev, a Vite plugin (`api/_lib/vite-plugin.ts`) serves them as middleware — no separate backend. In prod, thin platform adapters (`api/conversation/`, `api/persona/`) wrap the same handlers. Shared (non-endpoint) code lives under `api/_lib/` on purpose: Vercel turns every non-`_`-prefixed file under `api/` into a Serverless Function, so the handlers/types/plugin are kept under `_lib/` to avoid deploying ~15 junk functions (which would also exceed the Hobby-tier 12-function cap). See `api/API.md` → "Why `_lib/`?".
- **Config**: `config/*.json` holds branding and presets. Perception queries live on the persona (`layers.perception`, managed on Tavus) and are fetched live from the Tavus API — no frontend mirror.
- **Single experience**: One preset in `presets.config.json` drives everything. There is no preset menu and no custom persona wizard — `App.tsx` reads `presetsConfig.presets[0]` directly.
- **Lobby permission prompt**: a single `getUserMedia({video, audio})` call requests both tracks at once → one combined browser permission prompt. The acquired audio + video tracks are stopped and removed before joining so Daily takes over capture cleanly without re-prompting.
- **Closed captions + transcript**: conversations are created with `enable_closed_captions: true`. Per Tavus docs, `conversation.utterance.streaming` is the canonical event for **both** user and replica — it fires progressively for each turn with `inference_id`, accumulated `text`, `role`, and a `final` flag, and reflects what was actually spoken (interruptions are handled correctly). Entries are sorted by Tavus' `seq` (globally monotonic) so out-of-order arrivals over the data channel still render chronologically. The single-shot `conversation.utterance` is kept only as a carrier for Raven awareness fields (`user_visual_analysis` / `user_audio_analysis`); its speech payload is ignored. The TranscriptPanel sits beside the video (in-flow flex, the video shrinks when CC is open). Selectable / copy-pasteable with a "Copy all" button next to the close ×.
- **Call duration**: every conversation is created with `properties.max_call_duration: 600` (Tavus enforces server-side). A live `MM:SS / 10:00` timer in the title bar mirrors the cap and triggers a graceful auto-leave at 10:00.
- **Call control bar**: 4 buttons — mic / camera / CC / end intake. Noise cancellation is applied automatically by default via a mount-time `daily.updateInputSettings(...)` effect (no user toggle).
- **Developer Inspector**: always rendered — a right-docked, collapsible developer panel (`FloatingInspector`) portaled to `document.body`. Collapsed, it shows a small terminal-style launcher/toggle (`.dev-panel__toggle`, a chevron that flips ‹ / ›); expanded, it docks against the right edge as a full-height panel. It has three zones: (1) a **Live State vitals strip** pinned below the header (status pill + elapsed MM:SS, who's speaking, current objective + progress, guardrail violation counter); (2) an **Inspector tab** (objectives / guardrails / tools / Perception·Raven); (3) an **Events tab** (severity-colored CVI event console). Open/closed state and the active tab persist in localStorage under key `medical-intake.dev-panel.v3`, but it always **boots collapsed** so it never covers the replica on call entry.

## FSM Transitions

- **Entry (LOBBY)**: the app boots directly into LOBBY (`useExperienceState` maps the initial/empty phase to `LOBBY`; there is no WelcomeScreen). Customer-facing copy (intake intro, role headline, Jolene mention) lives on the LobbyScreen. `conversation.create()` fires from a `phase === "LOBBY"` effect in `App.tsx`, so creation runs in parallel with device selection.
- `LOBBY → INTRO`: User clicks "I'm ready". Mic is muted (INTRO = greeting phase).
- `INTRO → COLLECTING`: First `conversation.objective.completed` event arrives. Mic unmutes.
- `COLLECTING → RESULTS`: `initiateLeave()` fires (from `end_conversation` tool call, the End intake button, the title-bar close, or the 10-minute timer hitting the cap). Waits up to 5s for the Raven `conversation.perception-analysis` event, then transitions. RESULTS is the terminal phase.

## How Objectives Work

Objectives are defined on the Tavus persona and drive the intake flow. The frontend does NOT hardcode them.

1. **On app load**: `usePersonaObjectives` → `GET /api/persona/objectives` → fetches persona from Tavus API → gets `objectives_id` → fetches objectives → returns ordered list
2. **`useExperienceState`** seeds the progress panel with the real objective names from the API
3. **During conversation**: `InteractionBus` subscribes to Daily.js `app-message` events via `useDailyEvent`. CVI fires `conversation.objective.activated` and `conversation.objective.completed` events. These update the intake progress bar in real time.
4. **Output variables**: `conversation.objective.completed` carries `output_variables` — a dict of field name → value. These are stored in `sessionResult.objectiveOutputs`.

## Intake Objectives (managed on the persona — fetched live via `GET /api/persona/objectives`, not a local file)

Deployed objective chain on the current persona (`greeting → visit_documented → assessment_complete → confirmation`):

- `greeting` → outputs: `first_name`, `last_name`, `date_of_birth`
- `visit_documented` → outputs: `visit_reason`, `visit_category`, `medical_history`, `conditions`
- `assessment_complete` → outputs: `urgency_level`
- `confirmation` → outputs: (none) — the final step; the patient reviews and confirms the collected intake.

These are whatever the deployed persona declares — edit them in the Tavus dashboard. The frontend hardcodes no field names.

## Guardrails (managed on the persona — source of truth is the deployed persona, NOT a local file)

Guardrails are created/attached on the Tavus persona directly (dashboard or the Guardrails API) and fetched live at runtime via `GET /api/persona/guardrails`. There is no `persona/guardrails.json` — do not reintroduce one. The deployed medical persona enforces three **visual** privacy guardrails:

- `privacy_bystander` (visual): more than one person visible during the intake
- `privacy_environment` (visual): non-private setting (car, public space, shared room)
- `privacy_safety` (visual): signs of distress, coercion, or an unsafe environment

Clinical boundaries (never diagnose/prescribe, stay in scope) are enforced by the persona's **system prompt**, not guardrails.

**Actionability** (`src/lib/guardrailActions.ts` + `useGuardrailResponder`): a triggered guardrail can drive a participant-facing reaction, decided per guardrail. The inspector always logs every guardrail regardless. Current policy: `privacy_bystander` → replica speaks (pause until alone, via `conversation.respond`); `privacy_environment` → visual toast nudge; `privacy_safety` → inspector-only (never surfaced to the participant — could escalate). Default fallback: visual → speak, verbal → neither. Injected instructions carry a `[[guardrail-system]]` sentinel that `useUtteranceEvents` strips from the transcript.

## How the Results Hand-off Works

RESULTS is the terminal FSM phase. The ResultsScreen is a thank-you card telling the patient the clinical team will review the intake before their appointment; it also has a **View summary** button that opens the clinician-facing ReportScreen. Both render inside the RESULTS phase (toggled by `showReport` in `App.tsx`) — there is no separate REPORT FSM state.

The report is produced by the persona's `submit_intake_report` **post-call tool**, not by the app and not by Anthropic. After the session ends, Tavus runs the tool (an AI step fills the intake fields from the transcript) and records the rendered request on the conversation as an `application.post_call_action_executed` event. `useIntakeReport` polls `GET /api/conversation/get?conversation_id=...` (verbose) every 3s, up to 90s, until that event appears, then parses its `request.body` into an `IntakeReport` (summary, chief complaint, urgency level + rationale, the collected intake fields, Raven perception notes). DOB fields are normalized via `src/lib/utils/formatDate.ts`.

- `POST /api/conversation/post-call-result` is the tool's delivery destination — it just returns `200 { received: true }` so the tool resolves cleanly; the app reads the report back from the verbose conversation GET, not from this endpoint.
- Utterances are still captured during the call via `useUtteranceEvents`, and the persona objectives still accumulate in `SessionResult`.

## Magic Canvas

Magic Canvas (the SDK's default Tavus-served cards) renders persona-driven cards during the call — the name text-input, the date-of-birth calendar, and the urgency question card. Submitted values flow back into the conversation.

## How the Developer Inspector Works

The inspector is always rendered. It mounts as a **right-docked, collapsible developer panel** (`src/components/layout/FloatingInspector.tsx`) portaled to `document.body` (so an ancestor `transform` can't capture its `position: fixed`). Collapsed, it shows a small terminal-style launcher/toggle — a `.dev-panel__toggle` button with a chevron glyph that flips ‹ / ›; expanded, it docks against the right edge as a full-height panel (`.dev-panel`). Open/closed state and the active tab persist in localStorage under key `medical-intake.dev-panel.v3`, but the panel always **boots collapsed on every call entry** so it never covers the replica's face. When open, the panel mirrors its width into the `--dev-panel-inset` CSS variable so the call controls stay centered in the visible video area to its left.

The panel has three zones:

- **Zone 1 — Live State vitals strip** (`VitalsStrip.tsx`): always visible, pinned below the header so it never scrolls away. Row 1 is a status pill (Active / Shutting down / Ended) with a colored dot + elapsed `MM:SS`, plus who's speaking right now (Replica / You / Silence, with a pulse when not silent). Row 2 shows objective progress (`OBJ done/total` + the active objective label, dot pulsing) and a guardrail violation counter (`GR`) that turns red the instant a violation is recorded. (Optional `TURNS` / `INT` turn-taking metrics render when supplied.)
- **Zone 2 — Inspector tab**: wraps the `DeveloperInspector` (columns described below).
- **Zone 3 — Events tab** (`EventsConsole.tsx`): a severity-colored CVI event console (see below).

The two tabs are `inspector` and `events` (`DevPanelTab`); the Events tab is only shown when an event log is passed. Guardrail rows in Zone 2 can deep-link into Zone 3 (jumps to and flashes the matching event). The expandable side `TranscriptPanel` (toggled from the CallControlBar's CC button) shows the running list of utterances — it is a separate component, not a tab of the inspector.

**Events tab (`EventsConsole`):** a readable, severity-colored console for CVI events (not a wall of uniform green). Consecutive heartbeats (`system.replica_present`) collapse into one expandable row; rows are colored by severity (muted / neutral / amber / red) so the eye jumps to guardrail violations + shutdown; each row expands to its raw `properties` JSON with a per-row Copy button; a type filter dropdown plus "Copy All" and "Clear" toolbar buttons sit on top, with a live event count. Auto-scrolls to the newest event while stuck to the bottom.

The `DeveloperInspector` (Zone 2) renders four columns. ALL data flows from props sourced from the Tavus API or live CVI events — there are no hardcoded fallbacks. Columns:

- **Objectives** — driven by `usePersonaObjectives` + the `conversation.objective.{activated,completed}` events. In summary mode (post-call), objectives are tri-state: `done` (✓ completed), `active` (○ activated but not completed before the call ended), `not-reached` (— never activated, dim). The activated-but-not-completed state is tracked via an `activated` flag set on `ObjectiveProgress` by `activateObjective` / `completeObjective`.
- **Guardrails** — driven by `usePersonaGuardrails` (`GET /api/persona/guardrails`). Live data from Tavus, not hardcoded. If the API returns an empty list, the column renders empty (no synthetic fallback). Each entry is tagged with its modality after the name (e.g. `privacy_bystander · visual`, `privacy_environment · visual`). Live mode header reads `Guardrails scanning`; summary mode reads `Guardrails configured` (we don't track triggers, so we don't claim "passed").
- **LLM Tools** — driven by `usePersonaTools` (`GET /api/persona/tools` → `layers.llm.tools` + `layers.perception.visual_tools` + `layers.perception.audio_tools`, deduped by name). A tool flips to ✓ once the matching `conversation.tool_call` or `conversation.perception_tool_call` event has fired during the session (tracked by `useToolCallEvents`).
- **Perception · Raven** — combined visual + audio awareness stream. Appends each new observation from `user_visual_analysis` / `user_audio_analysis` (carried on `conversation.utterance` events via `useUtteranceEvents` — the only thing we still read from that event) and types out the latest entry one word at a time. Header dims to "disabled" when the persona's `perception_model` is `off`. Empty state shows `awaiting…`.

## Inspector Data Purity

Every value rendered in `DeveloperInspector` / `FloatingInspector` flows from props sourced from the Tavus API (via `usePersonaObjectives` / `usePersonaGuardrails` / `usePersonaTools`) or live CVI events (via `useObjectiveEvents` / `useToolCallEvents` / `useUtteranceEvents` / `usePerceptionAnalysis`). There are no inline `DEFAULT_*` / `LOCAL_*` / `FALLBACK_*` arrays populating inspector columns. `useGuardrailEvents` builds its tracking config from whatever guardrails the persona returns; no labels are hardcoded.

## Typography

The app ships two self-hosted typefaces (no Google Fonts):
- **Suisse Intl** (Light / Regular / Medium / Semibold) — UI sans, used for headings, body, and most buttons. Files in `public/fonts/SuisseIntl-*.woff2`, declared in `src/styles.css` via `@font-face`.
- **Berkeley Mono** — used for eyebrows, dev-tool labels, and the FloatingInspector chrome.

## API Routes

- `POST /api/conversation/create` — creates a Tavus conversation. Sets `properties.enable_closed_captions: true` so the live transcript stream feeds the TranscriptPanel, and `properties.max_call_duration: 600` for the 10-minute server-enforced cap.
- `POST /api/conversation/end` — ends a conversation.
- `GET /api/persona/objectives` — persona → objectives_id → ordered objective list.
- `GET /api/persona/guardrails` — persona → guardrails_id → guardrail data array.
- `GET /api/persona/tools` — persona → `layers.llm.tools` + perception tools + `perception_model`.
- `GET /api/conversation/get?conversation_id=...` — fetches a conversation with `verbose=true` (includes the `events[]` array). `useIntakeReport` polls this post-call for the `submit_intake_report` tool output.
- `POST /api/conversation/post-call-result` — delivery target for the `submit_intake_report` post-call tool; returns `200 { received: true }`.

## Key Conventions

- Hooks own state, components own rendering
- No API calls in components — use hooks or lib functions
- All Tavus API calls from browser go through `/api/*` proxies
- `TAVUS_API_KEY` has no `VITE_` prefix — never bundled into client. The Tavus API base URL is hardcoded to prod (`https://tavusapi.com`) in `api/_lib/handlers/tavus.ts` — not an env var.
- Config files use `_comment` keys, stripped at runtime by `loader.ts`

## Tavus API Auth

All Tavus endpoints use `x-api-key` header (not Bearer token).

## Event Types (CVI)

Events arrive via `useDailyEvent("app-message")` from `@daily-co/daily-react` and are dispatched through `InteractionBus`. The event payload is in `event.data` (may be a JSON string or parsed object).

- `conversation.objective.activated` — objective started, has `properties.objective_name`
- `conversation.objective.completed` — objective done, has `properties.objective_name` and `properties.output_variables`
- `conversation.perception-analysis` — end-of-call, has `properties.analysis` (markdown)
- `conversation.perception_tool_call` — Raven fired a visual/audio tool, has `properties.name`
- `conversation.tool_call` — LLM called a tool (e.g. `end_conversation`), has `properties.name`
- `conversation.utterance` — single-shot final-transcript event. We **do not** consume its speech text (the streaming event is authoritative); we only read the Raven awareness fields `user_visual_analysis` / `user_audio_analysis` that ride on user-role events.
- `conversation.utterance.streaming` — progressive transcript for **both** user and replica. Has `properties.inference_id` (per-turn ID), `properties.role` (`"user"` | `"replica"`), `properties.text` (accumulated, not delta), `properties.final` (boolean). All transcript text in the app derives from this event. Reflects what was actually spoken (correct on interrupt). Ordered by the event's `seq` field (globally monotonic) so out-of-order arrivals still render chronologically.

## Turn Detection (Sparrow-1)

Configured on the persona under `layers.conversational_flow` (managed on Tavus):
- `turn_taking_patience: "high"` — waits longer before speaking (patient may be slow)
- `replica_interruptibility: "verylow"` — AI is rarely interrupted mid-sentence
- `voice_isolation: "near"` — only picks up the patient's voice, not ambient

## Setup

Setup is manual. Users copy `.env.example` to `.env`, fill in `TAVUS_API_KEY`, set `persona_id` / `replica_id` in `config/presets.config.json` (the single source of truth), then run `npm run dev`. All Tavus calls go to prod (`https://tavusapi.com`, hardcoded).

## Scripts

- The persona (system prompt, objectives, guardrails, layers) is managed on Tavus directly (dashboard or API) — the deployed persona is the source of truth. There is no `create-persona` script and no local persona definition files; point `presets[0].persona_id` at a Tavus persona (or `npm run init` to copy a reference one).
- `npm run validate` — Validates config JSON against Zod schemas
- `npm run check-env` — Validates required env vars
- `npm run init` — Copies a reference persona into your Tavus account and writes its `persona_id` into the preset
