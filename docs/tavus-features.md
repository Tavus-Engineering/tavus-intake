# Tavus Features Used

## CVI (Conversational Video Interface)

The core real-time video intake session is powered by Tavus CVI, which uses Daily.js under the hood for WebRTC transport.

- **Component Library**: `@daily-co/daily-react` provides `DailyProvider`, `useDailyEvent`, and video components
- **Custom Hooks**: `use-call`, `use-local-screenshare`, `use-replica-ids` (in `src/components/video/hooks/`)
- **VideoProvider** wraps the CVI session in `DailyProvider`, scoping Daily.js state to the intake session only

## Replicas and Personas

A **replica** is the AI's video face/voice — a Phoenix-rendered video avatar attached to the persona via `replica_id`. Browse completed replicas at [platform.tavus.io/replicas](https://platform.tavus.io/replicas) and paste the desired ID into `replica_id` in `config/presets.config.json` (or leave it unset to use the persona's default replica).

A **persona** is the AI's complete identity — system prompt, objectives, guardrails, perception layer, conversational flow layer. It's created and edited in the [Tavus dashboard](https://platform.tavus.io/personas) or via the Tavus API — the deployed persona is the source of truth, and the app references it by `persona_id` in `config/presets.config.json`. There are no local persona definition files; the app fetches objectives, guardrails, and tools live at runtime.

## Objectives

Structured intake fields are modeled as Tavus Objectives, defined on the persona and fetched live at runtime (`GET /api/persona/objectives`) — the app never hardcodes them. The deployed persona's objectives chain in clinical order:

| Objective | Output Variables |
|-----------|-----------------|
| `greeting` | first_name, last_name |
| `visit_documented` | visit_reason, visit_category, medical_history, conditions |
| `assessment_complete` | (none) |
| `confirmation` | (none) |

These are whatever the deployed persona declares — edit them in the Tavus dashboard and the table above will drift; treat the persona as the source of truth.

Key objective behaviors:
- `confirmation_mode` — controls when an objective is considered satisfied (the coordinator decides, or the patient must explicitly confirm)
- `output_variables` — structured field values extracted from the conversation and returned in the completion event. They accumulate in `SessionResult.objectiveOutputs`. Some objectives intentionally declare no output variables.
- `next_required_objective` — enforces section ordering. The coordinator cannot skip or loop.

API: `POST /v2/objectives`

## Guardrails

Guardrails are managed directly on the deployed persona (Tavus dashboard or the Guardrails API) — the persona is the source of truth, not a file in this repo. The deployed medical persona enforces three **visual** privacy guardrails via Raven:

| Guardrail | Modality | What it detects | App reaction |
|-----------|----------|-----------------|--------------|
| `privacy_bystander` | visual | More than one person visible during the intake | Replica warmly pauses until the patient is alone |
| `privacy_environment` | visual | A non-private setting (car, public space, shared room) | A visual toast nudging toward privacy |
| `privacy_safety` | visual | Signs of distress, coercion, or an unsafe environment | Operator-only — surfaced in the inspector, never on the participant's screen |

Clinical boundaries like "never diagnose or prescribe" are enforced by the persona's **system prompt**, not a guardrail.

How the app reacts to each triggered guardrail — replica speaks, a toast, or inspector-only — is decided per guardrail in `src/lib/guardrailActions.ts`. A triggered guardrail arrives as an in-call app-message (the persona's guardrails have `app_message: true`), handled by `useGuardrailEvents`.

API: `POST /v2/guardrails`, attached to the persona via `guardrail_ids` / `guardrail_tags`.

## Perception (Raven)

Raven is Tavus's perception model that analyzes visual and audio input throughout the session. This persona configures four types:

| Query Type | When | Use |
|---|---|---|
| `ambient_awareness_queries` | Continuously | Real-time context fed to the LLM. The coordinator can acknowledge distress or pause if the environment changes. |
| `visual_awareness_queries` | Continuously | Visual observations focused on patient privacy and distress. Powers the `patient_alone` guardrail. |
| `audio_awareness_queries` | Continuously | Audio observations. The breathlessness query lets the coordinator notice a patient who sounds physically distressed. |
| `perception_analysis_queries` | Once, end of call | Full-session analysis. Results arrive as `conversation.perception-analysis` event. |

The four end-of-call analysis queries produce clinically meaningful observations:
- **Room Privacy** — was the environment appropriate for PHI collection?
- **Patient Distress** — were there signs of anxiety, pain, or emotional distress?
- **Patient Engagement** — was the patient able to respond clearly?
- **Audio Clarity** — was audio quality sufficient to accurately capture responses?

These observations are captured at end of call via the `conversation.perception-analysis` event and surfaced in the Developer Inspector.

## Conversational Flow (Sparrow)

Turn-taking is managed by Sparrow. This persona uses a patient-paced configuration:

```json
"conversational_flow": {
  "turn_detection_model": "sparrow-1",
  "turn_taking_patience": "high",
  "replica_interruptibility": "verylow",
  "voice_isolation": "near"
}
```

- `turn_taking_patience: "high"` — the coordinator waits a long time before speaking. Patients recalling medications, dates, or diagnoses need time. A coordinator that jumps in too early will interrupt recall and produce incomplete intake data.
- `replica_interruptibility: "verylow"` — the coordinator finishes its words before yielding. Questions are completed before the patient can begin responding.
- `voice_isolation: "near"` — focuses on the nearest speaker, reducing background noise from home or waiting room environments.

This configuration is sometimes called "patient-paced" — the opposite of fast casual conversation. It's intentionally slow and deliberate because the intake context demands it.

## LLM Tools

The persona's `layers.llm.tools` array defines the function calls the LLM can invoke during a conversation. The most important one in this app is `end_conversation` — when the replica decides the intake is finished, it fires `conversation.tool_call` with `name: "end_conversation"`, and `IntakeScreen` runs the leave flow.

Tool function summaries (`{ name, description }`) are fetched live via `GET /api/persona/tools` and rendered in the Developer Inspector's LLM TOOLS column. A tool flips to ✓ once its `conversation.tool_call` event fires.

## Closed Captions and Live Transcription

Closed captions are enabled by setting `properties.enable_closed_captions: true` on the `POST /v2/conversations` payload (handled in `api/_lib/handlers/conversation-create.ts`). With this on, Tavus emits two utterance event types:

- `conversation.utterance.streaming` — the canonical transcript event for **both** user and replica. It fires progressively for each turn with `inference_id` (per-turn ID), `role` (`"user"` | `"replica"`), `text` (accumulated, not delta), and `final` (boolean). Subsequent chunks for the same `inference_id` REPLACE the existing entry's text in `useUtteranceEvents`, so the displayed text reflects what was actually spoken (correctly truncated if the user interrupts). All transcript text in the app derives from this event.
- `conversation.utterance` (single-shot) — used ONLY as a carrier for the Raven awareness fields (`user_visual_analysis`, `user_audio_analysis`); its speech payload is ignored because the streaming event is authoritative.

`useUtteranceEvents` is the only consumer; the `TranscriptPanel` renders the full history.

The TranscriptPanel mounts beside the video as an in-flow flex item when the user clicks the CC button (the third button in the call control bar) — the video shrinks to make room (no overlay). The transcript is selectable / copy-pasteable, and a "Copy all" button sits next to the close ×. A text input at the bottom sends `conversation.respond` app-messages back to the replica — letting the patient type rather than speak when needed.

## Call Duration

Conversations are also created with `properties.max_call_duration: 600` (in seconds). Tavus force-ends the call after 10 minutes server-side. The IntakeScreen mirrors the cap with a live `MM:SS / 10:00` timer in the title bar and triggers a graceful leave at 10:00 so the UI ends cleanly at the same moment.

## Noise Cancellation

Daily.js exposes a noise cancellation processor via `updateInputSettings`. It is applied automatically by default on mount via a `daily.updateInputSettings({ audio: { processor: { type: "noise-cancellation" } } })` effect — there is no user-facing toggle (the previous toggle button was removed). The logic lives in `src/components/intake/CallControlBar.tsx`.

## Magic Canvas

Magic Canvas renders persona-driven input/question cards during the call — the name text-input, the date-of-birth calendar, and the urgency question card. Submitted values flow back into the conversation context. Magic Canvas is a preview feature that must be enabled for your account on production (the app talks to prod only).

## Event Types

| Event | When | Payload | Consumer |
|---|---|---|---|
| `conversation.objective.activated` | Objective started | `{ objective_name }` | `useObjectiveEvents` |
| `conversation.objective.completed` | Objective satisfied | `{ objective_name, output_variables }` | `useObjectiveEvents` |
| `conversation.tool_call` | LLM invoked a tool | `{ name, arguments }` | `useToolCallEvents` + `IntakeScreen` (for `end_conversation`) |
| `conversation.perception_tool_call` | Raven fired a visual/audio tool | `{ name, modality, arguments }` | `useToolCallEvents`, `useGuardrailEvents` |
| `conversation.utterance` | Single-shot final transcript | `{ role: "user", user_visual_analysis?, user_audio_analysis? }` — speech text ignored; read only for Raven awareness fields | `useUtteranceEvents` → Inspector |
| `conversation.utterance.streaming` | Progressive transcript for **both** user and replica (fires repeatedly per turn) | `{ inference_id, role, text, final, content_index? }` | `useUtteranceEvents` → TranscriptPanel |
| `conversation.perception-analysis` | End of call | `{ analysis: string }` (markdown) | `usePerceptionAnalysis` |

All events arrive via `useDailyEvent("app-message")` in `InteractionBus.tsx`. The `event.data` payload may be a JSON string or a parsed object depending on the client version — the bus normalizes this before dispatching.
