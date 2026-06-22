/**
 * usePersonaTools.ts
 *
 * Fetches the persona's tools (LLM + visual + audio) and perception model
 * from `GET /api/persona/tools` on mount. Used to render the inspector's
 * VARIABLES CAPTURED column and the PERCEPTION header label.
 *
 * Consumed by: App.tsx
 */

import { useState, useEffect } from "react";
import { fetchPersonaTools } from "@/lib/tavus/fetchPersonaTools";
import type { PersonaLayers, PersonaTool } from "@/types/experience";

const EMPTY_LAYERS: PersonaLayers = {
  llm: { model: null },
  tts: { engine: null },
  perception: { model: null },
  conversational_flow: {
    turn_detection_model: null,
    turn_taking_patience: null,
    replica_interruptibility: null,
  },
};

interface UsePersonaToolsReturn {
  llmTools: PersonaTool[];
  visualTools: PersonaTool[];
  audioTools: PersonaTool[];
  perceptionModel: string | null;
  layers: PersonaLayers;
  loading: boolean;
  error: string | null;
}

export function usePersonaTools(personaId?: string): UsePersonaToolsReturn {
  const [llmTools, setLlmTools] = useState<PersonaTool[]>([]);
  const [visualTools, setVisualTools] = useState<PersonaTool[]>([]);
  const [audioTools, setAudioTools] = useState<PersonaTool[]>([]);
  const [perceptionModel, setPerceptionModel] = useState<string | null>(null);
  const [layers, setLayers] = useState<PersonaLayers>(EMPTY_LAYERS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!personaId) return;

    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchPersonaTools(personaId)
      .then((data) => {
        if (!cancelled) {
          setLlmTools(data.llmTools ?? []);
          setVisualTools(data.visualTools ?? []);
          setAudioTools(data.audioTools ?? []);
          setPerceptionModel(data.perceptionModel ?? null);
          setLayers(data.layers ?? EMPTY_LAYERS);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load persona tools");
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [personaId]);

  return { llmTools, visualTools, audioTools, perceptionModel, layers, loading, error };
}
