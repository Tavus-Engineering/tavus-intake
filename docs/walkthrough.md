# End-to-End Walkthrough

This guide traces the complete flow from first clone to a finished intake session with results. Follow it step-by-step to see the entire system working before you start customizing.

## 1. Install and Set Up

```bash
git clone https://github.com/YOUR_USERNAME/tavus-intake.git
cd tavus-intake
npm install
cp .env.example .env
```

Open `.env` and fill in the values. Each variable is documented inline:

1. **`TAVUS_API_KEY`** — get one at [platform.tavus.io/api-keys](https://platform.tavus.io/api-keys). Required.

All Tavus API calls go to production (`https://tavusapi.com`) — the base URL is hardcoded, not an env var.

The `persona_id` and `replica_id` are **not** env vars — set them in `config/presets.config.json` (under `presets[0]`), which is the single source of truth:

1. **`persona_id`** — required. Pick an existing persona at [platform.tavus.io/personas](https://platform.tavus.io/personas) and paste its ID, or run `npm run init` to copy a reference persona into your account and write the ID into the preset.
2. **`replica_id`** — optional. If set, overrides the persona's default replica. Browse replicas at [platform.tavus.io/replicas](https://platform.tavus.io/replicas).

## 2. Configure the Persona

The persona — system prompt, intake objectives, guardrails, perception (Raven), and turn-taking (Sparrow) — is created and edited in the [Tavus dashboard](https://platform.tavus.io/personas) or via the Tavus API. The deployed persona is the source of truth; there are no local persona definition files. Point `presets[0].persona_id` in `config/presets.config.json` at it (or run `npm run init` to copy a reference persona and have its ID written for you). The app fetches the persona's objectives, guardrails, and tools live at runtime.

**Key rule**: keep the consent objective on `confirmation_mode: "manual"` — explicit patient consent is a legal and ethical requirement, so don't switch it to `"auto"`.

## 3. Validate Configuration

```bash
npm run validate
```

This runs the Zod schemas against your config files (`branding.config.json`, `presets.config.json`). It catches structural issues before you hit them at runtime.

## 4. Start the Dev Server

```bash
npm run dev
```

This chains three checks before Vite starts:
1. `check-env` — verifies `.env` has `TAVUS_API_KEY`
2. `validate` — runs schema validation on config files
3. `vite` — starts the development server

The Vite dev server serves the React SPA at **http://localhost:5173**. The `api/` directory is proxied by Vite in dev mode — no separate backend needed.

## 5. The Intake Session (What Happens at Runtime)

### App Startup

Before any screen renders, `App.tsx` mounts three parallel hooks:

- `usePersonaObjectives` → `GET /api/persona/objectives` → ordered objective list, seeds progress in `useExperienceState`
- `usePersonaGuardrails` → `GET /api/persona/guardrails` → live guardrail definitions for the inspector and `useGuardrailEvents`
- `usePersonaTools` → `GET /api/persona/tools` → deduped LLM/visual/audio tool list for the inspector's LLM TOOLS column, the `perception_model` string for the PERCEPTION column header, and the layer info (LLM, TTS, Perception, Sparrow models) used elsewhere in the app

By the time the patient hits the lobby, the app already knows the persona's full structure.

### Entry: LOBBY

The app boots directly into the LOBBY phase — `LobbyScreen` is the first screen the patient sees (there is no WelcomeScreen). At app load:
1. `App.tsx` renders `LobbyScreen` (`useExperienceState` maps the initial/empty phase to `LOBBY`)
2. A `phase === "LOBBY"` effect in `App.tsx` fires `POST /api/conversation/create` in the background, with `properties.enable_closed_captions: true` so the in-call utterance stream is available for the TranscriptPanel, and `properties.max_call_duration: 600` so Tavus force-ends the call after 10 minutes

This parallelism is intentional: conversation creation typically takes 2-4 seconds. By starting it on the LOBBY render rather than the join click, the wait is absorbed by device selection in the lobby.

### LobbyScreen

A two-column customer intro + hair-check. Left column: welcome eyebrow, "You're starting your medical intake" heading, 10-min description naming Jolene, and the "I'm ready" CTA. Right column: live camera preview + three device selectors. The screen acquires camera + microphone via a single `navigator.mediaDevices.getUserMedia({video, audio})` call so the browser shows one combined permission prompt. Both audio and video tracks are stopped and removed before joining so Daily takes over capture cleanly without re-prompting on join. The screen renders three controls:

- Live mirrored camera preview
- Camera / Microphone / Audio output (Speaker) dropdowns
- An "I'm ready" button

The "I'm ready" button shows "Connecting..." while the conversation is being created. Once permissions are granted AND the conversation URL has arrived, the button becomes active.

If permissions are denied, the preview is replaced by an inline message with a "Retry" button. If conversation creation fails, the error appears inline.

When the patient clicks the join button:
- The FSM advances to INTRO
- `IntakeScreen` renders and mounts the Daily.js CVI session, applying the chosen device IDs

### IntakeScreen — INTRO Phase

The Daily.js client connects to the conversation URL. The AI coordinator replica appears in the window-frame styled video stage. The title bar runs a live `MM:SS / 10:00` timer that mirrors the server-enforced `max_call_duration: 600` — when it hits 10:00 the UI triggers a graceful leave at the same moment Tavus force-ends the call. The 4-button control bar at the bottom of the frame has microphone, camera, CC (transcript), and end intake — all monochrome. Noise cancellation is applied automatically by default via a mount-time `daily.updateInputSettings(...)` effect; the previous toggle button was removed. The user mic is muted during INTRO so the greeting plays uninterrupted.

When the CC button is pressed, the `TranscriptPanel` mounts beside the video as an in-flow flex item — the video shrinks to make room (no overlay). The transcript is selectable and copy-pasteable, with a "Copy all" button next to the close ×. Per Tavus docs, both user and replica text come from `conversation.utterance.streaming` (progressive per-turn, keyed by `inference_id`, accumulated text replaces in place so interruptions display correctly). Entries are ordered by Tavus' `seq` (globally monotonic).

The coordinator opens with a warm greeting, introduces itself, and explains what information it will collect. The Developer Inspector is always rendered as a right-docked, collapsible developer panel. It boots collapsed (a small terminal-style toggle) so it never covers the replica; expanded, it docks against the right edge as a full-height panel with a pinned Live State vitals strip below the header (status + elapsed, who's speaking, current objective + progress, guardrail counter) above two tabs — an Inspector tab wrapping the `DeveloperInspector` panel (objective progress, live guardrails, captured tools, Raven perception state) and an Events tab (severity-colored CVI event console). Open/closed state + active tab persist in localStorage under `medical-intake.dev-panel.v3`. The running utterance log lives in the separate `TranscriptPanel` (toggled by the CC button) — it is no longer a tab inside the inspector. Every column reads exclusively from the Tavus API or live CVI events — no hardcoded fallbacks.

Raven begins running ambient awareness queries in the background:
- "Does the patient appear distressed, anxious, or in pain?"
- "Is the patient alone in the room, or is someone else visible?"

If the patient is not alone (another person visible in frame), the `patient_alone` guardrail (or whatever visual guardrails the persona declares) trips — the inspector flags it, and the coordinator may pause or redirect before collecting PHI.

### IntakeScreen — COLLECTING Phase

The first objective activates and the FSM transitions to COLLECTING. The `conversation.objective.activated` CVI event fires. `InteractionBus` dispatches it to `useObjectiveEvents`, which calls `experience.activateObjective(<objective_name>)`. The progress bar highlights the first section.

The objectives are defined on the persona and fetched live (`GET /api/persona/objectives`) — the frontend hardcodes none of them. The deployed persona's chain is `greeting → visit_documented → assessment_complete → confirmation`:

**`greeting`** — outputs: `first_name`, `last_name`

The coordinator opens warmly and captures the patient's name. The coordinator is patient-paced: it waits (`turn_taking_patience: "high"`) after the patient stops speaking and does not interrupt (`replica_interruptibility: "verylow"`).

**`visit_documented`** — outputs: `visit_reason`, `visit_category`, `medical_history`, `conditions`

The coordinator asks what brings the patient in today and documents the visit: the reason in the patient's own words, a category for the visit, relevant medical history, and any current conditions. It listens carefully and may ask follow-ups if a description is vague. It never diagnoses or interprets what the patient shares (clinical-scope is enforced by the system prompt).

**`assessment_complete`** — outputs: (none)

A no-output objective that marks the assessment portion as finished; the canonical structured data for these stages comes from tool-call arguments rather than `output_variables`.

**`confirmation`** — outputs: (none)

The closing objective. The coordinator confirms the captured information with the patient before wrapping up. When it completes, the structured intake flow is done.

Each objective fires `conversation.objective.completed` (carrying any `output_variables`) → `useObjectiveEvents` calls `experience.completeObjective(...)` → the progress bar advances. Objectives that declare no `output_variables` still complete; their data is captured via `conversation.tool_call` arguments instead.

### Transition to Results

When the leave flow runs (End intake button, title-bar close, `end_conversation` tool call from the replica, or the 10-minute timer hitting the cap):
1. `IntakeScreen.initiateLeave` calls `conversation.end()` to terminate the CVI session
2. The screen waits up to 5s for the `conversation.perception-analysis` event to arrive (so Raven's end-of-call analysis is captured)
3. `experience.finishSession(observations)` runs — `SessionResult` is assembled from accumulated objective outputs and perception observations
4. The FSM advances to RESULTS
5. `IntakeScreen` unmounts; `ResultsScreen` renders

### ResultsScreen

A patient-facing thank-you card — the terminal screen. It has the clinic name eyebrow, "Thanks for completing the intake." heading, and the notice that **the clinical team will review your intake before your appointment**. A **View summary** button opens the clinician-facing ReportScreen, which renders the intake summary produced by the persona's `submit_intake_report` post-call tool (via `useIntakeReport`, which polls `GET /api/conversation/get` until Tavus finishes the tool a few seconds after the call ends).

Below the card a divider separates a 5-pill "How was this experience?" rating row.

The Developer Inspector renders as a right-docked, collapsible `FloatingInspector` panel in summary mode reflecting post-call truth: objectives use a tri-state (`done` / `active` / `not-reached`); the guardrails column reads "Guardrails configured" (we don't track triggers); the perception column shows "no observations" if Raven didn't capture any. The panel is always rendered; open/closed state + active tab persist in localStorage under `medical-intake.dev-panel.v3`.

## 6. Deployment

The app is designed for [Vercel](https://vercel.com):

1. Push to GitHub
2. Import the repo in Vercel
3. Set environment variables in the Vercel dashboard:
   - `TAVUS_API_KEY`

   The `persona_id` and `replica_id` ship in `config/presets.config.json`, so they don't need to be set in the dashboard.
4. Deploy — Vercel automatically maps `api/*.ts` to serverless functions

For other platforms, adapt `api/*.ts` to your serverless runtime or wrap them in an Express server.

```bash
npm run build    # Type-checks and builds the production bundle
npm run preview  # Preview the production build locally
```

## 7. Adapting for a New Clinical Use Case

The fastest path to a different intake type (e.g., mental health intake, pediatric check-in, telehealth referral):

```bash
# Edit the persona in the Tavus dashboard:
# - objectives: new sections and fields
# - system prompt + perception tuned for the context
# - guardrails (Tavus dashboard or Guardrails API)

npm run validate

# Point config/presets.config.json at the persona (set persona_id / replica_id)
# (no other frontend changes needed — captured output_variables flow into
# SessionResult.objectiveOutputs automatically)

npm run dev
```

For detailed guidance on what to change and where, see [customization.md](customization.md).
