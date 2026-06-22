/**
 * ReportScreen.tsx
 *
 * Care-team-facing intake summary. Shows the urgency assessment, a summary
 * paragraph, the collected intake fields, and any privacy/well-being notes —
 * driven by the IntakeReport read from the persona's `submit_intake_report`
 * post-call tool (via useIntakeReport).
 *
 * Consumed by: App.tsx (RESULTS phase, "View summary")
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Spinner } from "@/components/ui/Spinner";
import { brandingConfig } from "@/lib/config/loader";
import type { IntakeReport } from "@/types/experience";

interface ReportScreenProps {
  report: IntakeReport | null;
  isLoading: boolean;
  error: string | null;
  onBack: () => void;
  /** Re-pulls the conversation to check for the post-call summary again. */
  onRetry: () => void;
}

const URGENCY_WARN = new Set(["urgent", "emergency"]);

/** Triggers a client-side download of `content` as a Markdown file. */
function downloadMarkdown(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function buildIntakeMarkdown(report: IntakeReport): string {
  const lines: string[] = [];
  lines.push("# Patient Intake Summary", "");
  if (report.urgencyLevel) {
    lines.push(`**Urgency:** ${report.urgencyLevel}${report.urgencyRationale ? ` — ${report.urgencyRationale}` : ""}`, "");
  }
  if (report.chiefComplaint) lines.push(`**Chief complaint:** ${report.chiefComplaint}`, "");
  if (report.summary) lines.push("## Summary", "", report.summary, "");
  if (report.fields?.length) {
    lines.push("## Collected information", "");
    for (const f of report.fields) lines.push(`- **${f.label}:** ${f.value}`);
    lines.push("");
  }
  if (report.perception) {
    const p = report.perception;
    lines.push("## Observed by perception — video & audio (Raven)", "");
    if (p.environment) lines.push(`- **Environment:** ${p.environment}`);
    if (p.demeanor) lines.push(`- **Demeanor:** ${p.demeanor}`);
    if (p.flags) lines.push(`- **Privacy & safety:** ${p.flags}`);
    if (p.notes) lines.push(p.notes);
    lines.push("");
  }
  return lines.join("\n");
}

export function ReportScreen({ report, isLoading, error, onBack, onRetry }: ReportScreenProps) {
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);
  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    },
    []
  );

  const handleExport = useCallback(() => {
    if (!report) {
      showToast("Summary is still generating — try again in a moment.");
      return;
    }
    downloadMarkdown("intake-summary.md", buildIntakeMarkdown(report));
    showToast("Summary exported as Markdown.");
  }, [report, showToast]);

  const fields = report?.fields ?? [];
  const perception = report?.perception;
  const hasStructuredPerception = Boolean(
    perception?.environment || perception?.demeanor || perception?.flags
  );
  const urgency = report?.urgencyLevel?.toLowerCase() ?? "";
  const urgencyWarn = URGENCY_WARN.has(urgency);

  return (
    <div className="theme-light screen-shell">
      <div className="report" style={{ animation: "fadeInUp 400ms ease both" }}>
        <div className="report__header">
          <div>
            <button type="button" className="report__back" onClick={onBack}>
              ← Back
            </button>
            <p className="report__eyebrow">{brandingConfig.clinicName} · Intake summary</p>
            <h1 className="report__title">Patient intake</h1>
            <p className="report__subtitle">
              For clinical review before the appointment
            </p>
          </div>
          <div className="report__actions">
            <button type="button" className="btn-outline" onClick={handleExport}>
              Export
            </button>
          </div>
        </div>

        {isLoading && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              marginBottom: 24,
              fontSize: 13,
              color: "var(--color-text-muted)",
            }}
          >
            <Spinner size={14} />
            <span>Generating intake summary...</span>
          </div>
        )}
        {error && (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 10,
              padding: 12,
              border: "1px solid var(--color-destructive)",
              color: "var(--color-destructive)",
              fontSize: 13,
              marginBottom: 24,
            }}
          >
            <span>{error}</span>
            <button
              type="button"
              className="btn-outline"
              onClick={onRetry}
              style={{ alignSelf: "flex-start" }}
            >
              Try again
            </button>
          </div>
        )}

        {/* Group A — everything the patient stated in the conversation. */}
        <div className="report__group-label">From the conversation</div>

        {/* URGENCY */}
        {report?.urgencyLevel && (
          <section className="report__section">
            <div className="report__section-label">Urgency assessment</div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <span
                style={{
                  display: "inline-block",
                  alignSelf: "flex-start",
                  padding: "4px 12px",
                  borderRadius: 999,
                  background: urgencyWarn
                    ? "var(--color-destructive, #b42318)"
                    : "var(--color-accent, #0B66C2)",
                  color: "#FFFFFF",
                  fontFamily: "var(--font-family-mono)",
                  fontSize: 12,
                  lineHeight: 1.4,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  whiteSpace: "nowrap",
                }}
              >
                {report.urgencyLevel}
              </span>
              {report.urgencyRationale && (
                <span style={{ fontSize: 13, color: "var(--color-text-muted)" }}>
                  {report.urgencyRationale}
                </span>
              )}
            </div>
          </section>
        )}

        {/* SUMMARY */}
        <section className="report__section">
          <div className="report__section-label">Summary</div>
          <p className="report__summary-body">
            {report?.summary || "Summary will appear once the intake is processed."}
          </p>
        </section>

        {/* CHIEF COMPLAINT */}
        {report?.chiefComplaint && (
          <section className="report__section">
            <div className="report__section-label">Chief complaint</div>
            <p className="report__summary-body">{report.chiefComplaint}</p>
          </section>
        )}

        {/* COLLECTED FIELDS */}
        <section className="report__section">
          <div className="report__section-label">Collected information</div>
          <div className="report__highlights">
            {fields.length === 0 && (
              <p style={{ color: "var(--color-text-muted)", fontSize: 13 }}>
                Collected fields will appear here once the intake is processed.
              </p>
            )}
            {fields.map((f, i) => (
              <div key={`${f.label}-${i}`} className="report__highlight">
                <div className="report__highlight-meta">{f.label}</div>
                <div className="report__highlight-quote">{f.value}</div>
              </div>
            ))}
          </div>
        </section>

        {/* Group B — perception-derived signals, kept visually distinct so the
            care team can tell at a glance this was observed by Raven from video
            & audio, NOT stated by the patient. */}
        {perception && (
          <>
            <div className="report__group-label report__group-label--perception">
              From video &amp; audio · perception
            </div>
            <section className="report__section report__perception">
              <div className="report__section-label">Observed by perception · Raven</div>
              <p className="report__perception-caption">
                Inferred by our perception model from the camera and microphone — not stated by the patient.
              </p>
              {hasStructuredPerception ? (
                <div className="report__highlights">
                  {perception.environment && (
                    <div className="report__highlight">
                      <div className="report__highlight-meta">Environment</div>
                      <div className="report__highlight-quote">{perception.environment}</div>
                    </div>
                  )}
                  {perception.demeanor && (
                    <div className="report__highlight">
                      <div className="report__highlight-meta">Demeanor</div>
                      <div className="report__highlight-quote">{perception.demeanor}</div>
                    </div>
                  )}
                  {perception.flags && (
                    <div className="report__highlight">
                      <div className="report__highlight-meta">Privacy &amp; safety</div>
                      <div className="report__highlight-quote">{perception.flags}</div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="report__summary-body">{perception.notes}</p>
              )}
            </section>
          </>
        )}
      </div>

      {toast && (
        <div className="demo-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
