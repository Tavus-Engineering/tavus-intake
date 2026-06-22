/**
 * ResultsScreen.tsx
 *
 * Screen 4 — patient-facing intake-complete confirmation, with a link into the
 * generated intake summary (produced by the persona's `submit_intake_report`
 * post-call tool).
 *
 * The report tool runs a few seconds *after* the session ends, so the "View
 * summary" button stays disabled — cycling through status copy — until the
 * summary is ready (or generation errors out, in which case ReportScreen shows
 * the error).
 *
 * Consumed by: App.tsx
 */

import { useEffect, useState } from "react";
import { brandingConfig } from "@/lib/config/loader";
import { Spinner } from "@/components/ui/Spinner";

/** Status copy cycled while the post-call summary is still generating. */
const GENERATING_STEPS = [
  "Reading transcript…",
  "Reviewing visuals…",
  "Compiling intake…",
  "Finalizing summary…",
];
const STEP_INTERVAL_MS = 8000;

/** Advances through the generating steps while `active`, holding on the last. */
function useGeneratingStep(active: boolean): string {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!active) {
      setIndex(0);
      return;
    }
    const id = window.setInterval(() => {
      setIndex((i) => Math.min(i + 1, GENERATING_STEPS.length - 1));
    }, STEP_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [active]);
  return GENERATING_STEPS[index];
}

interface ResultsScreenProps {
  onViewReport: () => void;
  /** "loading" while the post-call summary generates — gates the button. */
  reportStatus: "loading" | "ready" | "error";
}

export function ResultsScreen({ onViewReport, reportStatus }: ResultsScreenProps) {
  const isGenerating = reportStatus === "loading";
  const stepLabel = useGeneratingStep(isGenerating);

  return (
    <div className="theme-light results-shell">
      <div className="results-content" style={{ animation: "fadeInUp 400ms ease both" }}>
        <p className="results-eyebrow">{brandingConfig.clinicName}</p>
        <h1 className="results-heading">
          Thanks for completing the intake.
        </h1>
        <p className="results-desc">
          The clinical team will review your intake before your appointment.
        </p>
        <div style={{ marginTop: 8 }}>
          {isGenerating ? (
            <button type="button" className="btn-primary" disabled aria-live="polite">
              <Spinner size={16} color="#FFFFFF" />
              {stepLabel}
            </button>
          ) : (
            <button type="button" className="btn-primary" onClick={onViewReport}>
              View summary
              <span aria-hidden="true">→</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
