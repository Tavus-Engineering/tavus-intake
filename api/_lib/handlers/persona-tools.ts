/**
 * Handler: GET /api/persona/tools
 *
 * Fetches the persona's tools and perception model:
 *   GET /v2/personas/{persona_id} → layers.llm.tools,
 *                                    layers.perception.{visual_tools, audio_tools, perception_model}
 *
 * Returns deduped `{ name, description }` summaries for the LLM, visual, and
 * audio tools plus the perception model string. The developer inspector uses
 * this to populate the VARIABLES CAPTURED column and the PERCEPTION header.
 */

import type { RouteRequest, RouteResponse } from "./types.js";
import { TAVUS_API_BASE } from "./tavus.js";

interface TavusToolFunction {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
}

interface TavusTool {
  type?: string;
  function?: TavusToolFunction;
}

interface TavusPersonaPayload {
  layers?: {
    llm?: {
      model?: string | null;
      tools?: TavusTool[];
    };
    tts?: {
      tts_engine?: string | null;
      tts_engine_name?: string | null;
    };
    perception?: {
      perception_model?: string | null;
      visual_tools?: TavusTool[];
      audio_tools?: TavusTool[];
    };
    conversational_flow?: {
      turn_detection_model?: string | null;
      turn_taking_patience?: string | null;
      replica_interruptibility?: string | null;
    };
  };
}

interface PersonaToolSummary {
  name: string;
  description: string;
}

interface PersonaLayers {
  llm: { model: string | null };
  tts: { engine: string | null };
  perception: { model: string | null };
  conversational_flow: {
    turn_detection_model: string | null;
    turn_taking_patience: string | null;
    replica_interruptibility: string | null;
  };
}

function summarizeTools(tools: TavusTool[] | undefined): PersonaToolSummary[] {
  if (!Array.isArray(tools)) return [];
  return tools
    .map((tool) => {
      const fn = tool?.function;
      if (!fn || !fn.name) return null;
      return {
        name: fn.name,
        description: fn.description ?? "",
      };
    })
    .filter((t): t is PersonaToolSummary => t !== null);
}

/**
 * The dedicated tools endpoint (GET /v2/personas/{id}/tools?verbose=true) returns
 * a bare array of inline `{ name, description, parameters }` tools, but we also
 * tolerate OpenAI-style `{ type, function: { name, description } }` and
 * `{ tools }` / `{ data }` wrappers in case the shape varies.
 */
interface EndpointTool {
  type?: string;
  function?: { name?: string; description?: string };
  name?: string;
  description?: string;
}

function summarizeEndpointTools(payload: unknown): PersonaToolSummary[] {
  const wrapper = payload as
    | { tools?: EndpointTool[]; data?: EndpointTool[] }
    | EndpointTool[]
    | null;
  const raw: EndpointTool[] = Array.isArray(wrapper)
    ? wrapper
    : wrapper?.tools ?? wrapper?.data ?? [];
  return raw
    .map((t) => {
      const name = t.function?.name ?? t.name;
      if (!name) return null;
      return { name, description: t.function?.description ?? t.description ?? "" };
    })
    .filter((t): t is PersonaToolSummary => t !== null);
}

export async function personaTools(req: RouteRequest): Promise<RouteResponse> {
  if (req.method !== "GET") {
    return { status: 405, body: { error: "Method not allowed" } };
  }

  const apiKey = process.env.TAVUS_API_KEY;
  const personaId = req.query?.persona_id;

  if (!apiKey) {
    return { status: 500, body: { error: "TAVUS_API_KEY not configured" } };
  }
  if (!personaId) {
    return { status: 500, body: { error: "persona_id not provided — set persona_id in config/presets.config.json" } };
  }

  try {
    const personaRes = await fetch(
      `${TAVUS_API_BASE}/v2/personas/${personaId}`,
      { headers: { "x-api-key": apiKey } }
    );

    if (!personaRes.ok) {
      const text = await personaRes.text();
      console.error("[persona/tools] Persona fetch failed:", personaRes.status, text);
      return { status: personaRes.status, body: { error: text } };
    }

    const persona = (await personaRes.json()) as TavusPersonaPayload;
    const llmToolsFromPersona = summarizeTools(persona.layers?.llm?.tools);

    // LLM tools are sourced from the dedicated tools endpoint
    // (GET /v2/personas/{id}/tools?verbose=true). Fall back to the persona's
    // layers.llm.tools only if that endpoint is unavailable, so the inspector
    // never blanks out on an API hiccup.
    let llmTools = llmToolsFromPersona;
    try {
      const toolsRes = await fetch(
        `${TAVUS_API_BASE}/v2/personas/${personaId}/tools?verbose=true`,
        { headers: { "x-api-key": apiKey } }
      );
      if (toolsRes.ok) {
        llmTools = summarizeEndpointTools(await toolsRes.json());
      } else {
        const text = await toolsRes.text();
        console.warn(
          `[persona/tools] tools endpoint ${toolsRes.status}; using persona layers.llm.tools:`,
          text
        );
      }
    } catch (err) {
      console.warn(
        "[persona/tools] tools endpoint error; using persona layers.llm.tools:",
        err
      );
    }

    const visualTools = summarizeTools(persona.layers?.perception?.visual_tools);
    const audioTools = summarizeTools(persona.layers?.perception?.audio_tools);
    const perceptionModel = persona.layers?.perception?.perception_model ?? null;

    const flow = persona.layers?.conversational_flow;
    const layers: PersonaLayers = {
      llm: { model: persona.layers?.llm?.model ?? null },
      tts: {
        engine:
          persona.layers?.tts?.tts_engine ??
          persona.layers?.tts?.tts_engine_name ??
          null,
      },
      perception: { model: perceptionModel },
      conversational_flow: {
        turn_detection_model: flow?.turn_detection_model ?? null,
        turn_taking_patience: flow?.turn_taking_patience ?? null,
        replica_interruptibility: flow?.replica_interruptibility ?? null,
      },
    };

    return {
      status: 200,
      body: { llmTools, visualTools, audioTools, perceptionModel, layers },
    };
  } catch (err) {
    console.error("[persona/tools] Error:", err);
    return { status: 500, body: { error: "Failed to load persona tools" } };
  }
}
