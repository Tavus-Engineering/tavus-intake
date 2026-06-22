/**
 * usePerceptionAnalysis.ts
 *
 * Listens for the end-of-call `conversation.perception-analysis` event via
 * the interaction bus. Parses the analysis markdown and exposes it as
 * structured observations.
 *
 * Fires ONCE at end of call — not a real-time stream. The in-call event uses
 * hyphens ("conversation.perception-analysis"); the webhook variant uses
 * underscores ("application.perception_analysis"). We listen for the in-call
 * form only.
 *
 * Section labels come straight from the markdown headers Raven returns —
 * there is no local id→label mapping. The persona's
 * `layers.perception.perception_analysis_queries` are the source of truth for
 * which queries are active.
 *
 * Consumed by: IntakeScreen, ResultsScreen
 * Tavus docs: https://docs.tavus.io/sections/event-schemas/conversation-perception-analysis
 */

import { useState, useCallback, useRef } from "react";
import type { TavusEvent, PerceptionAnalysisEvent } from "@/types/events";
import type { PerceptionObservation } from "@/types/experience";
import { parsePerceptionAnalysis } from "@/lib/utils/formatSummary";

export function usePerceptionAnalysis() {
  const [observations, setObservations] = useState<PerceptionObservation[]>([]);
  const receivedRef = useRef(false);

  const handleEvent = useCallback((event: TavusEvent) => {
    if (event.event_type !== "conversation.perception-analysis") return;
    // Guard against duplicate events — Daily can replay app-messages.
    if (receivedRef.current) return;
    receivedRef.current = true;

    const perceptionEvent = event as PerceptionAnalysisEvent;
    const analysis = perceptionEvent.properties.analysis;

    const parsed = parsePerceptionAnalysis(analysis);
    setObservations(parsed);
  }, []);

  return {
    observations,
    handleEvent,
  };
}
