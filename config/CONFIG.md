# Config

## What Lives Here

This folder holds the **frontend configuration** — the files that tell the web application how to present the intake experience. These are separate from the persona definition (which lives in `persona/` and gets sent to the Tavus API). Config files never leave the browser; they're imported at build time and used by React hooks and components.

There are two config files:

| File | Purpose |
|------|---------|
| `presets.config.json` | The single medical intake preset (persona_id, replica_id, title, description) |
| `branding.config.json` | Clinic display name (rendered as the ResultsScreen eyebrow) |

> **Where did `perception.config.json` go?** Perception queries (visual, audio, end-of-call analysis) live on the Tavus persona under `layers.perception` and are fetched live via `GET /v2/personas/{id}`. There is no longer a local copy in this folder — the persona is the single source of truth. The ResultsScreen renders the markdown headers Raven returns directly as observation labels, so no id→label mapping is needed in the frontend.

## presets.config.json

This file defines the intake experience configuration. The medical intake app has a single preset — the intake itself. There is no preset menu and no custom persona wizard; the app boots straight into the Lobby, and the single preset supplies the `persona_id` and `replica_id` for conversation creation.

```json
{
  "presets": [
    {
      "id": "medical-intake",
      "title": "Medical Intake",
      "description": "Complete a structured patient intake with an AI that collects demographics, symptoms, history, medications, and consent.",
      "icon": "medical",
      "persona_id": "pa5ad6596ef5",
      "replica_id": "rf4e9d9790f0",
      "default_persona_id": "pa5ad6596ef5"
    }
  ]
}
```

### Fields

| Field | What it does |
|-------|-------------|
| `id` | Unique identifier for the preset. Used internally as a key. |
| `title` | Display name. Used in the conversation creation payload as the session identifier. |
| `description` | Human-readable description of the intake type. |
| `icon` | Icon key (currently `"medical"`). Controls which icon the `IntakeIcon` component renders. |
| `persona_id` | The Tavus persona ID. **Paste in an existing persona's ID** (or run `npm run init` to copy a reference one). Until it's set, the app cannot create conversations. |
| `replica_id` | The Tavus replica ID. **Set this during setup.** If left empty, Tavus uses the persona's default replica. |
| `default_persona_id` | Optional. Reference persona that `npm run init` copies into your Tavus account; leave it as shipped unless you want a different reference. |

### Why there is only one preset

This repo is designed to be a single-purpose intake experience. The patient arrives directly in the lobby — there is no menu of intake types or a custom builder. If you want to offer multiple intake types (e.g., primary care intake vs. specialist referral intake), add presets to this array and add a preset-selection screen to the frontend FSM. See [SRC.md](../src/SRC.md) for FSM guidance.

### Setting persona_id and replica_id

`presets[0]` in this file is the single source of truth for `persona_id` and `replica_id` — they are **not** environment variables. You have two options:

- **Use an existing Tavus persona.** Pick one from [platform.tavus.io/personas](https://platform.tavus.io/personas) and paste its ID into `presets[0].persona_id` in this file. Optionally set `presets[0].replica_id` to override the persona's default replica.
- **Copy a reference persona.** Run `npm run init` — it copies a reference persona into your Tavus account and writes the new `persona_id` directly into `presets[0].persona_id` here. The persona itself is then managed in the Tavus dashboard.

At runtime, `App.tsx` reads `presetsConfig.presets[0]` and uses `persona_id` and `replica_id` from this file when calling `/api/conversation/create`.

## branding.config.json

Holds the clinic display name. `clinicName` is the only field — it renders as the ResultsScreen eyebrow. The patient-facing entry screen is the LobbyScreen, whose copy is hardcoded in the component (there is no WelcomeScreen).

```json
{
  "clinicName": "Wellspring Health"
}
```

### Fields

| Field | What it does |
|-------|-------------|
| `clinicName` | Clinic display name used as the ResultsScreen eyebrow. |

### Customizing for a specific clinic

Set `clinicName` to your health system or clinic name. The rest of the patient-facing copy (LobbyScreen intro, CTA labels) is hardcoded in the screen components — edit those directly if you need to change them.

## Perception (lives on the persona, not in config)

Perception queries are configured on the Tavus persona under `layers.perception`. At runtime the app fetches the persona via `GET /api/persona/tools`, surfaces the `perception_model` in the inspector header, and renders the end-of-call `conversation.perception-analysis` markdown directly — section headers Raven returns become observation labels.

To change perception queries, edit the persona in the Tavus dashboard (or via the Tavus API). There is no frontend label mapping to keep in sync.

## How Config Connects to Other Parts

- **The persona's objectives** (managed on Tavus, fetched live) define what the AI collects. Captured `output_variables` flow into `SessionResult.objectiveOutputs` — there is no per-field mapping in config or component code.
- **The persona's `layers.perception`** defines the perception queries (visual, audio, end-of-call analysis). There is no frontend mirror — the deployed persona is the single source of truth, fetched via the Tavus API.
- **`presets.config.json`** is read by `App.tsx` at startup. `presetsConfig.presets[0]` is the single intake preset. `App.tsx` uses it to create the conversation and pass `persona_id` and `replica_id` to the API.
- **`branding.config.json`** is loaded via `src/lib/config/loader.ts`; its `clinicName` is consumed by `ResultsScreen.tsx`.
- **`src/lib/config/loader.ts`** imports the two config JSON files, strips `_comment` fields, and validates them against Zod schemas. If your config is malformed, the app won't build.
- **`src/lib/config/schema.ts`** defines the Zod validation schemas. If you add new fields to the config, update the schema too.

## Common Mistakes

- **Leaving `persona_id` empty** — The most common issue after cloning. The app needs a valid `persona_id` in `presets.config.json` (the single source of truth — it's no longer an env var). Either paste in an existing persona's ID or run `npm run init` to copy a reference persona, which writes the resulting ID here automatically.
- **Adding `_comment` fields without `_` prefix** — The loader strips keys starting with `_`. If you use `comment` instead of `_comment`, Zod validation will reject the unknown field.
- **Claiming "private and secure" for a non-HIPAA context** — The LobbyScreen copy is hardcoded in the component. If you deploy for a use case that isn't HIPAA-governed, update that patient-facing copy to make accurate claims.
