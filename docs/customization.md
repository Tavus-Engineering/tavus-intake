# Customization Guide

## Changing the Intake Fields

Intake fields are determined by the `output_variables` on the persona's objectives. To add, remove, or rename a field, edit the relevant objective in the [Tavus dashboard](https://platform.tavus.io/personas) (or via the Tavus API) — add or remove a variable name from its `output_variables`. The app fetches objectives live at runtime.

The frontend doesn't hardcode a per-section field map for rendering. Captured `output_variables` flow into `SessionResult.objectiveOutputs`.

Note: there are no field names pinned in the frontend or in any handler, so renaming a variable on an objective flows through automatically; no code change is needed.

## Adding a New Intake Section

To add an entirely new clinical section (e.g., "Social History"), in the [Tavus dashboard](https://platform.tavus.io/personas):

1. Add a new objective with the section's fields as `output_variables`
2. Insert it into the chain by updating `next_required_objective` on the preceding objective

The frontend fetches objectives dynamically from the Tavus API at startup — no code changes are needed. The new section's outputs will accumulate in `SessionResult.objectiveOutputs` automatically.

## Customizing Guardrails

Guardrails are managed directly on the persona — via the Tavus dashboard or the [Guardrails API](https://docs.tavus.io/api-reference/guardrails/create-guardrails) — and the deployed persona is the source of truth. Create each guardrail (`POST /v2/guardrails`) and attach it via `guardrail_ids` / `guardrail_tags`. Each guardrail has:
- `guardrail_name` — unique identifier (snake_case)
- `guardrail_prompt` — the behavioral rule (be specific: "Do not X" or "Never Y")
- `modality` — `"verbal"` for spoken behavior, `"visual"` for visually-enforced rules (requires Raven)

The deployed medical persona uses visual privacy guardrails (`privacy_bystander`, `privacy_environment`, `privacy_safety`). How the app *reacts* to each triggered guardrail — replica speaks, a toast, or inspector-only — is decided per guardrail in `src/lib/guardrailActions.ts`.

## Changing Perception Queries

Raven perception is configured on the persona under `layers.perception` (edit it in the Tavus dashboard or via the API). There are four query types:

- **`ambient_awareness_queries`** — fed to the LLM continuously so the coordinator can react to visual/audio cues in real time
- **`visual_awareness_queries`** — real-time visual Raven observations
- **`audio_awareness_queries`** — real-time audio Raven observations
- **`perception_analysis_queries`** — run once at end of call; the resulting Raven analysis arrives as the `conversation.perception-analysis` event and is captured in the session result

The persona is the single source of truth — there is no frontend mirror to update.

## Changing the Branding

Edit `config/branding.config.json` to set `clinicName` — the clinic display name rendered as the eyebrow on the ResultsScreen thank-you card. It is the only branding field.

The patient-facing entry screen is the LobbyScreen (there is no WelcomeScreen). Its intake intro copy and CTA label are hardcoded in `src/screens/LobbyScreen.tsx` — edit that component directly if you need to change them.

## Changing the Replica

Update `replica_id` in `config/presets.config.json` (browse replicas at [platform.tavus.io/replicas](https://platform.tavus.io/replicas)).

Different replicas have different voices, cadences, and visual styles. For a pediatric or geriatric use case, a replica with a softer, slower delivery may be more appropriate than the default. Test the replica end-to-end before deploying — the coordinator's perceived warmth and patience vary significantly by replica.

## Adding Multiple Intake Types

The current app has one intake type (the single medical preset). To support multiple intake types (e.g., primary care vs. specialty referral vs. mental health):

1. Add entries to `config/presets.config.json` — each needs its own `persona_id` and `replica_id`
2. Add a preset-selection screen to `src/screens/` that lets the patient pick an intake type
3. Update the FSM in `useExperienceState` and `App.tsx` to route through the new screen
4. Create a separate persona for each intake type in the [Tavus dashboard](https://platform.tavus.io/personas) and reference each by `persona_id`

See [SRC.md](../src/SRC.md) for FSM guidance.

## Tuning Turn-Taking

The coordinator's pacing is configured on the persona under `layers.conversational_flow` (edit it in the Tavus dashboard or via the API):

- `turn_taking_patience` — how long the coordinator waits before speaking after the patient stops. Currently `"high"`. For faster-paced screening contexts you might try `"medium"`, but always test with real patients — what feels natural to a developer often feels rushed to an anxious patient.
- `replica_interruptibility` — how easily the patient can interrupt the coordinator. Currently `"verylow"`. This is intentional: the coordinator finishes its questions before yielding.
- `voice_isolation` — `"near"` focuses on the closest speaker. Keep this setting for any intake involving background noise (home environments, waiting rooms).
