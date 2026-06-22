/**
 * Handler: GET /api/persona/guardrails
 * Fetches guardrails from the Tavus API by:
 *   1. GET /v2/personas/{persona_id} → guardrails_id
 *   2. GET /v2/guardrails/{guardrails_id} → guardrail data array
 *
 * Returns the raw `data` array of guardrail entries.
 */

import type { RouteRequest, RouteResponse } from "./types.js";
import { TAVUS_API_BASE } from "./tavus.js";

interface TavusGuardrail {
  guardrail_name: string;
  guardrail_prompt: string;
  modality: string;
}

export async function personaGuardrails(req: RouteRequest): Promise<RouteResponse> {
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
    // Step 1: Get persona to find guardrails_id
    const personaRes = await fetch(
      `${TAVUS_API_BASE}/v2/personas/${personaId}`,
      { headers: { "x-api-key": apiKey } }
    );

    if (!personaRes.ok) {
      const text = await personaRes.text();
      console.error("[persona/guardrails] Persona fetch failed:", personaRes.status, text);
      return { status: personaRes.status, body: { error: text } };
    }

    const persona = (await personaRes.json()) as { guardrails_id?: string };
    const guardrailsId = persona.guardrails_id;

    if (!guardrailsId) {
      return { status: 200, body: { data: [] } };
    }

    // Step 2: Fetch guardrails
    const guardrailsRes = await fetch(
      `${TAVUS_API_BASE}/v2/guardrails/${guardrailsId}`,
      { headers: { "x-api-key": apiKey } }
    );

    if (!guardrailsRes.ok) {
      const text = await guardrailsRes.text();
      console.error("[persona/guardrails] Guardrails fetch failed:", guardrailsRes.status, text);
      return { status: guardrailsRes.status, body: { error: text } };
    }

    const guardrailsData = (await guardrailsRes.json()) as { data?: TavusGuardrail[] };
    const data: TavusGuardrail[] = guardrailsData.data ?? [];

    return { status: 200, body: { data } };
  } catch (err) {
    console.error("[persona/guardrails] Error:", err);
    return { status: 500, body: { error: "Failed to load guardrails" } };
  }
}
