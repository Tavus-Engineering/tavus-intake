# Persona

The Tavus persona — the warm, patient-paced "Jolene" medical intake coordinator: system prompt, intake objectives, guardrails, perception (Raven), and conversational flow (Sparrow) — is **managed directly on Tavus** (the [dashboard](https://platform.tavus.io/personas) or the Tavus API). The deployed persona is the single source of truth; there are no local persona definition files in this repo.

To use a persona, point `presets[0].persona_id` (and optional `replica_id`) in `config/presets.config.json` at it. The frontend fetches the persona's objectives, guardrails, and tools live from the Tavus API at runtime — there's nothing local to keep in sync. Each objective's `output_variables` accumulate in `SessionResult.objectiveOutputs`.

- Guardrails: the deployed persona enforces visual privacy guardrails (`privacy_bystander`, `privacy_environment`, `privacy_safety`). How the app *reacts* to each (replica speaks / toast / inspector-only) is configured in `src/lib/guardrailActions.ts`. See the [Tavus Guardrails guide](https://docs.tavus.io/sections/conversational-video-interface/guardrails).
- Objectives: [Tavus Objectives guide](https://docs.tavus.io/sections/conversational-video-interface/persona/objectives).

## Files

| File | Purpose |
|------|---------|
| `sample_answers.json` | Dev-only canned patient replies, keyed by `objective_name`. Powers the FloatingInspector's "Inject sample answer" button during a live call. Not sent to Tavus. |
