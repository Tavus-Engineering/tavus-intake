/**
 * formatSummary.ts
 *
 * Parses the markdown analysis string from the
 * `conversation.perception-analysis` event into structured
 * `PerceptionObservation` objects. The analysis field is markdown with one
 * section per perception_analysis_query — each section starts with a bold
 * header (e.g., `**Room Privacy:**`).
 *
 * Section headers are used directly as observation labels — no local id/label
 * mapping. The persona's `layers.perception.perception_analysis_queries` are
 * the source of truth for which queries are active; this parser just renders
 * whatever Raven returns.
 *
 * Consumed by: hooks/usePerceptionAnalysis.ts
 * Tavus docs: https://docs.tavus.io/sections/event-schemas/conversation-perception-analysis
 */

import type { PerceptionObservation } from "@/types/experience";

/** Slugify a header into a stable id (e.g. "Room Privacy" -> "room_privacy"). */
function slugify(header: string): string {
  return header
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function parsePerceptionAnalysis(
  analysisMarkdown: string
): PerceptionObservation[] {
  // Split on markdown bold headers (`**Header:**`); sections alternates as
  // [preText, header1, body1, header2, body2, ...].
  const sections = analysisMarkdown.split(/\*\*([^*]+)\*\*/);
  const observations: PerceptionObservation[] = [];

  for (let i = 1; i < sections.length; i += 2) {
    const header = sections[i].replace(/:$/, "").trim();
    const body = (sections[i + 1] ?? "").trim();
    if (!header) continue;

    observations.push({
      id: slugify(header) || `section_${i}`,
      label: header,
      analysis: body,
    });
  }

  return observations;
}
