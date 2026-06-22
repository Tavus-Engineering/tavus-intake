# Frontend Source Code

## What Lives Here

This is the React + Vite frontend application. It renders the medical intake experience: a real hair-check lobby (mounted on first load), the live CVI session with a transcript panel and call control bar, a patient-facing results card, and a clinician-facing intake report. The ResultsScreen thanks the patient and offers a **View summary** button that opens the ReportScreen — an intake summary built from the persona's `submit_intake_report` post-call tool (read back from the conversation, no Anthropic key).

## Structure

```
src/
├── App.tsx                    Root component — FSM-based screen routing
├── main.tsx                   Vite entry point
├── styles.css                 Global styles
├── vite-env.d.ts              Vite environment type declarations
├── screens/                   Rendered screens (no WelcomeScreen — the app boots into LOBBY)
│   ├── LobbyScreen.tsx         Patient-facing entry screen — two-column customer intro + hair-check: welcome eyebrow / heading / 10-min description / Jolene mention / CTA on the left, live camera preview + device selectors on the right
│   ├── IntakeScreen.tsx        Live CVI session — window-frame video stage
│   ├── ResultsScreen.tsx       Patient-facing thank-you card; a "View summary" button opens the ReportScreen (both render inside the RESULTS phase)
│   └── ReportScreen.tsx        Clinician-facing intake summary, rendered from useIntakeReport (the submit_intake_report post-call tool)
├── components/
│   ├── video/                 Tavus CVI integration (Daily.js wrappers)
│   │   ├── VideoProvider.tsx     Wraps @daily-co/daily-react DailyProvider
│   │   ├── ConversationView.tsx  Layout wrapper around <Conversation />
│   │   ├── InteractionBus.tsx    Dispatches CVI app-message events to hooks
│   │   ├── components/           Daily wiring: conversation/, audio-wave/,
│   │   │                         daily-provider/
│   │   └── hooks/                use-call, use-local-screenshare,
│   │                             use-replica-ids
│   ├── layout/
│   │   └── FloatingInspector.tsx Right-docked, collapsible developer panel.
│   │                              Collapsed = small terminal-style toggle;
│   │                              expanded = full-height panel docked right,
│   │                              with three zones: a pinned Live State
│   │                              VitalsStrip below the header, an Inspector
│   │                              tab (wraps DeveloperInspector), and an Events
│   │                              tab (EventsConsole). Open/closed state + active
│   │                              tab persist in localStorage under
│   │                              `medical-intake.dev-panel.v3`; always boots
│   │                              collapsed. Rendered through a portal at
│   │                              document.body. Forwards all data to
│   │                              DeveloperInspector via props — no hardcoded
│   │                              fallbacks.
│   ├── inspector/
│   │   └── DeveloperInspector.tsx  Four-column dark panel (Objectives,
│   │                               Guardrails, LLM Tools, Perception ·
│   │                               Raven). Rendered inside FloatingInspector.
│   │                               Always rendered. Summary
│   │                               mode reflects post-call truth: tri-state
│   │                               objectives (done/active/not-reached),
│   │                               "Guardrails configured", and "no
│   │                               observations" if Raven didn't capture any.
│   │                               Every column reads from props sourced from
│   │                               the Tavus API or CVI events — no
│   │                               hardcoded fallbacks.
│   ├── intake/
│   │   └── TranscriptPanel.tsx  In-flow flex panel beside the video (video
│   │                            shrinks to make room when CC is open),
│   │                            opened by the CC button. Transcript is
│   │                            selectable / copy-pasteable with a Copy all
│   │                            button next to the ×. Driven by
│   │                            conversation.utterance.streaming for BOTH
│   │                            user and replica — one entry per inference_id,
│   │                            text grows as chunks arrive, entries ordered
│   │                            by Tavus' `seq`.
│   └── ui/
│       └── Spinner.tsx         Loading spinner
├── hooks/                     Application-level state management
│   ├── useConversation.ts     Creates/ends CVI conversations via API proxy
│   ├── useExperienceState.ts  FSM state machine + objective progress tracking
│   ├── useObjectiveEvents.ts  conversation.objective.activated / .completed
│   ├── useGuardrailEvents.ts  Detects visual guardrail violations
│   ├── useGuardrailResponder.ts  Drives the replica's in-character reply to an actionable guardrail via conversation.respond
│   ├── usePerceptionAnalysis.ts  Parses Raven end-of-call analysis event
│   ├── useToolCallEvents.ts   Tracks tool_call + perception_tool_call names
│   ├── useUtteranceEvents.ts  conversation.utterance.streaming for BOTH user
│   │                          and replica (keyed by inference_id, text grows
│   │                          as chunks arrive, ordered by seq) → unified
│   │                          running transcript. Also extracts Raven
│   │                          awareness fields off the single-shot
│   │                          conversation.utterance (its speech payload is
│   │                          intentionally ignored to avoid double-rendering).
│   ├── useSpeakingState.ts       Tracks who's speaking (replica / you / silence) for the vitals strip
│   ├── useEventLog.ts            Accumulates CVI events for the Events console (consecutive heartbeats folded)
│   ├── useElapsedTime.ts         MM:SS elapsed-time counter for the title-bar timer
│   ├── useDevPanel.ts            Persists FloatingInspector open/closed state + active tab in localStorage
│   ├── useIsMobile.ts            Viewport check for responsive layout
│   ├── usePersonaObjectives.ts   GET /api/persona/objectives
│   ├── usePersonaGuardrails.ts   GET /api/persona/guardrails
│   ├── usePersonaTools.ts        GET /api/persona/tools (+ perception_model)
│   └── useIntakeReport.ts        Post-call: polls GET /api/conversation/get (verbose) for the
│                                 submit_intake_report tool output → IntakeReport (no Anthropic)
├── lib/
│   ├── config/                Config loading + Zod validation
│   │   ├── loader.ts          Imports JSON configs, strips _comment keys, validates
│   │   └── schema.ts          Zod schemas for presets and branding
│   ├── tavus/                 Typed fetch wrappers for API proxy endpoints
│   │   ├── client.ts          Base fetch wrapper (apiGet, apiPost)
│   │   ├── createConversation.ts / endConversation.ts
│   │   ├── fetchObjectives.ts / fetchGuardrails.ts / fetchPersonaTools.ts
│   │   └── types.ts           Tavus API response types
│   └── utils/
│       ├── formatDate.ts      Date-of-birth parsing / validation / formatting (used by the intake report)
│       └── formatSummary.ts   Parses perception-analysis markdown → observations
└── types/
    ├── config.ts              PresetsConfig, BrandingConfig
    ├── events.ts              CVI event payload types
    └── experience.ts          ExperiencePhase, ObjectiveProgress,
                               PerceptionObservation, SessionResult,
                               GuardrailDefinition, PersonaTool, IntakeReport
```

## Key Patterns

### FSM-Based Routing

`App.tsx` renders the current screen based on `ExperiencePhase`:

```
LOBBY → INTRO → COLLECTING → RESULTS
```

The app boots directly into LOBBY — `useExperienceState` maps the initial/empty phase (and the legacy `""`/`"welcome"`/`"lobby"` hash values) to `LOBBY`, and `App.tsx` has no WELCOME case. (The `WELCOME` enum value still exists in the `ExperiencePhase` type but is never rendered.) RESULTS is the terminal phase. `useExperienceState` owns the FSM and transitions based on:
- User actions (`goToLobby`, `goToIntake`)
- CVI events (first `conversation.objective.completed` → COLLECTING; leave flow → RESULTS)

There is no preset menu and no custom persona wizard. The single preset from `config/presets.config.json` is the only experience — `App.tsx` reads `presetsConfig.presets[0]` directly.

### Conversation Pre-creation

The CVI conversation is created on entry to LOBBY — *in parallel* with the patient finishing the lobby device picker. A one-shot `useEffect` in `App.tsx` watches `experience.phase === "LOBBY"` and fires `conversation.create(...)` once on the transition (guarded by `!conversationUrl && !isCreating && !error` so it never fires twice). Since the app boots straight into LOBBY, creation kicks off on first load; the LobbyScreen shows "Connecting…" until the create call resolves. The conversation is always created with `enable_closed_captions: true` (so the in-call utterance stream is available for the TranscriptPanel) and `max_call_duration: 600` (10-minute server-enforced cap that the IntakeScreen title-bar timer mirrors).

### Hooks Own State, Components Own Rendering

All state logic lives in `src/hooks/`. Screens consume hooks and pass data as props to components. Components never make API calls or manage complex async state.

### Live persona — no hardcoded lists

`usePersonaObjectives`, `usePersonaGuardrails`, and `usePersonaTools` fetch the persona's objectives, guardrails, and tools from the Tavus API at startup. The frontend never hardcodes objective names, guardrail names, tool names, or the perception model — every signal in the Developer Inspector flows from props sourced from the Tavus API or live CVI events. There are no inline `DEFAULT_*` / `LOCAL_*` / `FALLBACK_*` arrays populating inspector columns; if a hook returns an empty list, the corresponding column renders empty.

### Typography

Two self-hosted typefaces (no Google Fonts):
- **Suisse Intl** (Light / Regular / Medium / Semibold) — UI sans, used for headings, body, and most buttons. Files in `public/fonts/SuisseIntl-*.woff2`, declared in `src/styles.css` via `@font-face`.
- **Berkeley Mono** — used for eyebrows, dev-tool labels, and the FloatingInspector chrome.

### CVI Event Flow

1. `VideoProvider` wraps the call in `DailyProvider` from `@daily-co/daily-react`
2. `InteractionBus` subscribes to `app-message` events via `useDailyEvent` and dispatches each event to every registered handler
3. Hooks register handlers:
   - `useObjectiveEvents` — objective.activated / .completed
   - `useGuardrailEvents` — perception_tool_call → flips guardrails to triggered
   - `useToolCallEvents` — tool_call + perception_tool_call → flips inspector tools to ✓
   - `useUtteranceEvents` — utterance → appended to the transcript array
   - `usePerceptionAnalysis` — perception-analysis (end-of-call) → parsed observations
4. `IntakeScreen` also registers its own handler for `conversation.tool_call` to detect the replica firing `end_conversation`, which initiates the leave flow.
5. `useExperienceState` reacts to objective updates and advances the FSM.

### API Calls Go Through Proxies

Frontend code in `src/lib/tavus/` calls `/api/*` endpoints, never `tavusapi.com` directly. The API proxy layer (`api/_lib/handlers/`) attaches `TAVUS_API_KEY` server-side and hits prod `https://tavusapi.com` (hardcoded in `tavus.ts`, not an env var). All `/api/*` routes proxy the Tavus API.

## Screen Details

### LobbyScreen

The patient-facing entry screen (the app boots straight into it — there is no WelcomeScreen). Content-first intro + pre-call hair-check / device-select. Renders an eyebrow ("Welcome"), a heading ("You're starting your medical intake"), a 10-minute description naming the AI coordinator (Jolene), and the "I'm ready" CTA on the left, with the device controls on the right. Acquires camera + microphone via a single `navigator.mediaDevices.getUserMedia({video, audio})` call so the browser shows one combined permission prompt (Daily isn't joined yet). Both audio and video tracks are stopped and removed before joining so Daily takes over capture cleanly without re-prompting. Renders a live mirrored video preview, three device selectors (Camera / Microphone / Audio output), and an "I'm ready" button. The chosen device IDs are lifted to `App.tsx` and applied when Daily joins inside `IntakeScreen`.

If `isCreating` is true, the join button shows "Connecting...". If `error` is set, the error appears inline. The "Retry" button re-runs `getUserMedia` if permissions were denied.

### IntakeScreen

The live CVI session. Mounts `VideoProvider` (which wraps `DailyProvider`) and `ConversationView`, with `InteractionBus` and `GreetingMute` rendered as children. The viewport is wrapped in a window-frame styled container with a status dot, decorative title-bar lines (now also hosting a live `MM:SS / 10:00` timer that mirrors the server-enforced `max_call_duration: 600` and triggers a graceful auto-leave at 10:00), and a PiP self-view silhouette.

The call control bar at the bottom of the video frame has 4 monochrome buttons:
1. Microphone toggle
2. Camera toggle
3. CC (closed captions) — opens the `TranscriptPanel` beside the video (the video shrinks to make room — no overlay)
4. End intake (leave flow)

Noise cancellation is applied automatically by default via a mount-time `daily.updateInputSettings({ audio: { processor: { type: "noise-cancellation" } } })` effect — the previous toggle button was removed, so users can no longer turn it off.

The `TranscriptPanel` mounts as an in-flow flex item when the CC button is pressed (the video shrinks to make room). Its live captions come from `useUtteranceEvents`, which listens to `conversation.utterance.streaming` — the canonical transcript event for BOTH user and replica (one entry per `inference_id`, text grows as chunks arrive, entries ordered by Tavus' `seq`). There is no polling. The single-shot `conversation.utterance` is read only for Raven awareness fields (`user_visual_analysis`, `user_audio_analysis`) that flow into the inspector; its speech payload is ignored. The transcript is selectable / copy-pasteable, with a "Copy all" button next to the close ×, and an integrated text input at the bottom sends `conversation.respond` events back to the replica.

The Developer Inspector is rendered as a `FloatingInspector` — a right-docked, collapsible developer panel with two tabs ("inspector" + "events") portaled to `document.body`. Collapsed it shows a small terminal-style toggle; expanded it docks against the right edge as a full-height panel with a pinned Live State vitals strip below the header. Always rendered during the call. The running transcript is NOT a tab here — it lives in the separate `TranscriptPanel`. Open/closed state + active tab persist in localStorage under `medical-intake.dev-panel.v3`; the panel always boots collapsed.

During the call Magic Canvas renders persona-driven cards (the name text-input, the date-of-birth calendar, and the urgency question card). Submitted values flow back into the conversation context.

### ResultsScreen

Patient-facing thank-you card — the terminal screen. Centered card with the clinic name eyebrow, "Thanks for completing the intake." heading, and the notice that **the clinical team will review your intake before your appointment**. A **View summary** button (`onViewReport`) flips `App.tsx`'s `showReport` state to open the clinician-facing ReportScreen; both render inside the RESULTS phase (there is no separate REPORT FSM state).

The Developer Inspector mounts as a right-docked, collapsible `FloatingInspector` panel in summary mode reflecting post-call truth: tri-state objectives (`done` ✓ / `active` ○ / `not-reached` —); the guardrails column reads "Guardrails configured" (we don't track triggers); the perception column shows "no observations" if Raven didn't capture any.

### ReportScreen

Clinician-facing intake summary, shown inside the RESULTS phase when **View summary** is clicked. Rendered from the `useIntakeReport` hook: after the call ends, the persona's `submit_intake_report` post-call tool runs server-side (an AI step fills the fields from the transcript) and Tavus records the result on the conversation as an `application.post_call_action_executed` event. `useIntakeReport` polls `GET /api/conversation/get?...` (verbose) every 3s, up to 90s, until that event appears, then parses its `request.body` into an `IntakeReport` (summary, chief complaint, urgency level + rationale, the collected intake fields, Raven perception notes). DOB fields are normalized via `src/lib/utils/formatDate.ts`. The screen shows a loading state while polling, a friendly error with a **Try again** button if it times out (re-pulls the conversation and restarts the poll window), and a back button to return to the thank-you card. No Anthropic key is involved — the summary is produced entirely by the Tavus post-call tool.

## Hook Details

### useExperienceState

Owns the FSM. Exposes:
- `phase: ExperiencePhase`
- `objectives: ObjectiveProgress[]` — ordered intake objectives with labels and completion status
- `currentObjective`, `currentObjectiveIndex`
- `progress: { completed: number; total: number }`
- `sessionResult: SessionResult | null` — set when phase is RESULTS
- `goToLobby()`, `goToIntake()`
- `activateObjective()`, `completeObjective()`, `finishSession()`

Also syncs the current phase to a URL hash (`#lobby`, `#intake`, `#results`) and listens for browser back/forward via `popstate`. Back navigation to INTRO/COLLECTING/RESULTS is blocked when the underlying state isn't present.

### useConversation

Manages conversation lifecycle. Exposes:
- `conversationUrl: string | null`
- `conversationId: string | null`
- `isCreating`, `isEnding`, `error`
- `create(title, personaId?, replicaId?)` — calls `/api/conversation/create`
- `end()` — calls `/api/conversation/end`

### usePersonaObjectives / usePersonaGuardrails / usePersonaTools

Three parallel hooks that fetch persona structure live at startup:

- `usePersonaObjectives` returns the ordered objective list with labels, used by `useExperienceState` to seed progress.
- `usePersonaGuardrails` returns the `GuardrailDefinition[]` array — passed into the inspector and used to build the live `useGuardrailEvents` config.
- `usePersonaTools` returns `{ llmTools, visualTools, audioTools, perceptionModel, layers }`. The first three are deduped by name in `App.tsx` and rendered in the inspector's LLM TOOLS column. The `perceptionModel` string is used to dim the Perception · Raven column to "disabled" when the persona's `perception_model` is `off`. `layers` is plumbed through the app for future use.

### useObjectiveEvents

Subscribes to `conversation.objective.activated` and `conversation.objective.completed` and forwards to the caller-supplied callbacks. `useExperienceState.completeObjective` is called for completion events; this is what advances the FSM from INTRO to COLLECTING on the first completion.

### useGuardrailEvents

Builds tracking state from a caller-supplied list of `{ guardrail_name, modality }`. Listens for `conversation.perception_tool_call` and fuzzy-matches the tool name against known visual guardrail names to flip them to triggered. Also exposes a `toastMessage` for the most recent trigger.

### useToolCallEvents

Listens for both `conversation.tool_call` (LLM function calls) and `conversation.perception_tool_call` (Raven tool fires) and accumulates the unique set of tool names seen this session. The inspector's LLM TOOLS column shows tools as ✓ once their name appears in this set.

### useUtteranceEvents

Listens for `conversation.utterance.streaming` (the canonical transcript event for BOTH user and replica) and accumulates `{ id, role, text, timestamp }` entries — keyed by `inference_id`, text grows as chunks arrive, ordered by `seq`. Powers the TranscriptPanel; never auto-pruned. It also reads the single-shot `conversation.utterance` event, but only for the Raven awareness fields (`user_visual_analysis` / `user_audio_analysis`) — that event's speech payload is ignored.

### usePerceptionAnalysis

Listens once for the end-of-call `conversation.perception-analysis` event, parses the markdown via `parsePerceptionAnalysis`, and exposes the resulting `PerceptionObservation[]`.

### useIntakeReport

Enabled once the FSM reaches RESULTS. Polls `GET /api/conversation/get?conversation_id=...` (verbose) every 3s, up to 90s, looking for the `application.post_call_action_executed` event emitted by the persona's `submit_intake_report` post-call tool. When found, parses the tool's `request.body` into an `IntakeReport` (summary, chief complaint, urgency level + rationale, intake fields, perception notes; DOB values formatted via `formatDate`). Exposes `{ report, isLoading, error, retry }` — `isLoading` while polling, `error` on timeout, and `retry()` to re-pull the conversation and restart the poll window from scratch. The post-call tool runs a few seconds *after* the session ends, which is why this polls rather than fetching once.

## What to Change for a New Use Case

For most changes (different intake fields, different persona, different branding), you **don't need to modify any frontend code**. The persona, objectives, guardrails, and config files drive the experience.

You'd modify `src/` if you need to:
- Add or remove screens (change the FSM in `useExperienceState` and `App.tsx`)
- Display new types of CVI events (add an event handler in `useToolCallEvents`-style hooks, register it in IntakeScreen)
- Add multiple intake types (add a preset-selection screen, expand the FSM, and add presets to `config/presets.config.json`)
- Change the ResultsScreen copy or rating row (edit `src/screens/ResultsScreen.tsx`)
