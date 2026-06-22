# Architecture

## Overview

The Medical Intake Experience is a single-page React app that uses Tavus Conversational Video Interface (CVI) to conduct structured patient intake sessions. The architecture separates concerns into layers:

```
Browser                          Server (Vercel Serverless)          Tavus API
──────                           ──────────────────────────          ─────────
src/screens/*                    api/conversation/create.ts   →     POST /v2/conversations
  ↕                              api/conversation/end.ts      →     POST /v2/conversations/{id}/end
src/hooks/*                      api/persona/*.ts             →     GET  /v2/personas/{id} (objectives/guardrails/tools)
  ↕
src/components/video/*  ←→  @daily-co/daily-react (Daily.js)  ←→  Tavus CVI Events
```

## Screen Flow

```
LOBBY → INTRO → COLLECTING → RESULTS
```

The app boots directly into LOBBY (there is no WelcomeScreen; `useExperienceState` maps the initial/empty phase to `LOBBY`). Each rendered FSM state maps to a screen:

| State | Screen | What happens |
|-------|--------|-------------|
| `LOBBY` | `LobbyScreen` | Patient-facing entry screen — two-column customer intro + hair-check. Left: welcome eyebrow, "You're starting your medical intake" heading, 10-min description naming Jolene, and an "I'm ready" CTA. Right: live camera preview via a single `getUserMedia({video, audio})` call (one combined browser permission prompt) + three device selectors (Camera / Microphone / Audio output). The acquired audio + video tracks are stopped and removed before joining so Daily takes over capture cleanly without re-prompting. Conversation creation fires on entry to this phase, in parallel with device selection. The chosen device IDs bubble up to App and are applied to the Daily join. |
| `INTRO` | `IntakeScreen` | Coordinator gives opening greeting. The user mic is muted during this phase so the greeting is not interrupted. The title bar runs a live `MM:SS / 10:00` timer that mirrors the server-enforced `max_call_duration: 600` and triggers a graceful auto-leave at 10:00. The 4-button control bar (mic / camera / CC / end intake) sits at the bottom — noise cancellation is applied automatically on mount, no user toggle. |
| `COLLECTING` | `IntakeScreen` | Active intake data collection. Mic unmutes on the first `conversation.objective.completed` event. |
| `RESULTS` | `ResultsScreen` / `ReportScreen` | Patient-facing thank-you card; a **View summary** button opens the clinician-facing ReportScreen (an intake summary from the `submit_intake_report` post-call tool). Both render inside this terminal phase — there is no separate REPORT state. |

`INTRO` and `COLLECTING` both render `IntakeScreen`. The Daily.js connection stays mounted across the boundary; the FSM state distinguishes pre-collection (greeting, mic muted) from active collection.

## Data Flow

### 1. App Startup

When `App.tsx` mounts, three persona hooks fire in parallel:

- `usePersonaObjectives` → `GET /api/persona/objectives` → persona → `objectives_id` → ordered objective list with labels (used by `useExperienceState` to seed progress)
- `usePersonaGuardrails` → `GET /api/persona/guardrails` → persona → `guardrails_id` → `data` array of `{ guardrail_name, guardrail_prompt, modality }` (used live by the inspector and `useGuardrailEvents`)
- `usePersonaTools` → `GET /api/persona/tools` → persona → `layers.llm.tools`, perception tools, `perception_model`, and a `layers` info object describing the LLM model, TTS engine, Perception model, and Sparrow turn-detection model. Drives the inspector's LLM TOOLS column and PERCEPTION column header.

Everything is fetched from the live persona — no hardcoded objective/guardrail/tool lists.

### 2. Lobby Entry (Conversation Pre-creation)

The app boots straight into the LOBBY phase (there is no WelcomeScreen transition). An effect in `App.tsx` watches for `phase === "LOBBY"` and fires `conversation.create(...)` once on entry — `POST /api/conversation/create` runs in the background while the patient is choosing devices.

The conversation is created with `properties.enable_closed_captions: true` so the live utterance stream is available for the TranscriptPanel inside the call, and `properties.max_call_duration: 600` so Tavus force-ends the call after 10 minutes (the title-bar timer mirrors the cap).

This parallelism is key: by the time the patient finishes selecting their camera, microphone, and audio output, the conversation is usually already prepared. The Lobby shows a loading state (`isCreating: true`) on the "I'm ready" button until the conversation URL arrives.

### 3. Lobby → Intake Session

When the patient clicks Join:
- FSM advances to INTRO
- `IntakeScreen` mounts `VideoProvider` (Daily.js `DailyProvider`)
- The Daily.js client connects to the conversation URL returned by Tavus
- The AI coordinator's replica appears and begins the opening greeting

### 4. Live Intake Session (INTRO → COLLECTING → RESULTS)

During the session, `InteractionBus` subscribes to `app-message` events from Daily.js and dispatches them to the registered hooks. The events that matter:

- `conversation.objective.activated` → `useObjectiveEvents` → `experience.activateObjective(name)`.
- `conversation.objective.completed` → `useObjectiveEvents` → `experience.completeObjective(name, outputs)`. The first one transitions the FSM from INTRO to COLLECTING; `objectiveOutputs` accumulates.
- `conversation.tool_call` → `useToolCallEvents` flips the matching tool to ✓ in the inspector. If the tool name is `end_conversation`, `IntakeScreen` initiates the leave flow.
- `conversation.perception_tool_call` → `useToolCallEvents` flips the matching perception tool to ✓; `useGuardrailEvents` checks for visual guardrail violations.
- `conversation.utterance.streaming` (BOTH user and replica, progressive) → `useUtteranceEvents` upserts an entry keyed by `inference_id`; subsequent chunks REPLACE the entry's text in place (text is accumulated, not delta), so the displayed text reflects what was actually spoken if interrupted. Entries are ordered by Tavus' `seq` so out-of-order arrivals over the data channel still render chronologically. Per Tavus docs this is the canonical event for both roles.
- `conversation.utterance` (single-shot final) → `useUtteranceEvents` reads ONLY the Raven awareness fields (`user_visual_analysis`, `user_audio_analysis`) off this event; the speech payload is intentionally ignored to avoid double-rendering.
- `conversation.perception-analysis` → `usePerceptionAnalysis` parses the end-of-call Raven markdown into `PerceptionObservation[]`.

The leave flow runs when the user hits End intake / the title-bar close, when the replica fires the `end_conversation` tool, OR when the title-bar 10-minute timer hits the cap. `IntakeScreen.initiateLeave` calls `conversation.end()`, then waits up to `PERCEPTION_WAIT_MS` (5s) for the perception-analysis event to arrive before calling `experience.finishSession(observations)`. `finishSession`:
1. Stores `perceptionObservations` in state
2. Advances the FSM to RESULTS

### 5. ResultsScreen

The ResultsScreen receives `experience.sessionResult: SessionResult`. It:
1. Renders the patient-facing thank-you card telling the patient that the clinical team will review their intake before their appointment. A **View summary** button (`onViewReport`) flips `App.tsx`'s `showReport` state to open the clinician-facing ReportScreen.
2. The Developer Inspector renders as a right-docked, collapsible `FloatingInspector` panel in summary mode reflecting post-call truth (tri-state objectives, "Guardrails configured", and "no observations" if Raven didn't capture any). Collapsed, it shows a small terminal-style toggle; expanded, it docks against the right edge as a full-height panel with a pinned Live State vitals strip above the Inspector/Events tabs. Open/closed state + active tab persist in localStorage under `medical-intake.dev-panel.v3`; the panel always boots collapsed. Every column reads exclusively from the Tavus API or live CVI events — no hardcoded fallbacks.

### 6. ReportScreen (within RESULTS)

When **View summary** is clicked, `App.tsx` renders the ReportScreen instead of the thank-you card (both live inside the RESULTS phase). The report is produced by the persona's `submit_intake_report` **post-call tool** — not by the app, and not by Anthropic. Once the session ends, Tavus runs the tool (an AI step fills the intake fields from the transcript) and records it on the conversation as an `application.post_call_action_executed` event. `useIntakeReport` polls `GET /api/conversation/get?...` (verbose) every 3s, up to 90s, until that event appears, then parses its `request.body` into an `IntakeReport` (summary, chief complaint, urgency level + rationale, intake fields, perception notes). It shows a loading state while polling and, on timeout, a friendly error with a **Try again** button that re-pulls the conversation and restarts the poll window (the tool sometimes lands a little late). `POST /api/conversation/post-call-result` is the tool's delivery endpoint (it just acks `200`); the app reads the report back from the verbose GET.

RESULTS is the terminal phase.

## Key Principles

- **One screen, one file.** Screens consume hooks and pass data down as props.
- **Separate CVI plumbing from UI.** Everything Daily.js/Tavus-specific lives under `src/components/video/`.
- **Hooks own state, components own rendering.** No API calls in components.
- **API keys stay server-side.** The `api/` directory proxies all Tavus API calls (to prod `https://tavusapi.com`, hardcoded in `api/_lib/handlers/tavus.ts`).
- **Conversation pre-creation.** The conversation starts being created when the app boots into the lobby, not when the patient clicks "I'm ready". This eliminates the most noticeable wait in the patient journey.

## FSM Transitions

```
LOBBY            (entry screen; conversation.create fires on entry, in background)
  │  patient picks devices, clicks "I'm ready"
  ▼
INTRO            (mic muted)
  │  first conversation.objective.completed
  ▼
COLLECTING       (mic unmuted)
  │  initiateLeave (End intake / title-bar close / end_conversation tool / 10:00 cap)
  │  waits up to 5s for conversation.perception-analysis
  ▼
RESULTS           (terminal — patient sees the "clinical team will review your intake" card)
```

State transitions are managed by `useExperienceState`, which advances based on:
- User navigation (`goToLobby`, `goToIntake`)
- CVI events (first `conversation.objective.completed` → COLLECTING, leave flow → RESULTS)
- Browser back/forward — `useExperienceState` syncs to the URL hash but blocks restoring INTRO/COLLECTING/RESULTS without the underlying state.
