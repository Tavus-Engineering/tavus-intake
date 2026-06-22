/**
 * fetchPersonaTools.ts
 *
 * Fetches the persona's tools and perception model from the server-side proxy.
 *
 * Consumed by: hooks/usePersonaTools.ts
 */

import { apiGet } from "./client";
import type { PersonaTools } from "@/types/experience";

export async function fetchPersonaTools(personaId?: string): Promise<PersonaTools> {
  const url = personaId
    ? `/api/persona/tools?persona_id=${encodeURIComponent(personaId)}`
    : "/api/persona/tools";
  return apiGet<PersonaTools>(url);
}
