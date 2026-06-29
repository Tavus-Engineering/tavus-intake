/**
 * useIntakeReport.ts
 *
 * Reads the clinical intake summary produced by the persona's
 * `submit_intake_report` post-call tool. After the session ends, Tavus runs the
 * tool (an AI step fills the fields from the transcript) and records the
 * rendered request on the conversation as an
 * `application.post_call_action_executed` event. We poll
 * `GET /api/conversation/get?...` (verbose) until that event appears, then parse
 * its `request.body` into an IntakeReport.
 *
 * The post-call tool runs *after* the session concludes and can take a couple of
 * minutes to produce the report, so this polls on an interval up to a timeout
 * (MAX_WAIT_MS) rather than fetching once.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { apiGet } from "@/lib/tavus/client";
import { formatDateOfBirth, isDateOfBirthLabel } from "@/lib/utils/formatDate";
import type { IntakeReport, PerceptionSignals } from "@/types/experience";

const POLL_INTERVAL_MS = 3000;
// The Tavus post-call tool typically takes ~2–2.5 min to run after the session
// ends, so we wait up to 4 min before surfacing the error (Try again restarts).
const MAX_WAIT_MS = 240_000;
const POST_CALL_EVENT = "application.post_call_action_executed";
const TOOL_NAME = "submit_intake_report";

interface ConversationEvent {
  event_type?: string;
  properties?: Record<string, unknown>;
}
interface VerboseConversation {
  events?: ConversationEvent[];
}

/** The tool's `request.body` may arrive as an object or a JSON string. */
function toBodyObject(body: unknown): Record<string, unknown> | null {
  if (!body) return null;
  if (typeof body === "object") return body as Record<string, unknown>;
  if (typeof body === "string") {
    try {
      const parsed = JSON.parse(body);
      return typeof parsed === "object" && parsed ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return null;
}

/** The intake-fields field is interpolated into the body as a JSON string. */
function parseJsonArray(v: unknown): Record<string, unknown>[] {
  if (Array.isArray(v)) return v as Record<string, unknown>[];
  if (typeof v === "string" && v.trim()) {
    try {
      const parsed = JSON.parse(v);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Sentinels the post-call tool emits for a field it couldn't fill. We hide
 * these rows so the summary doesn't show "not provided" for things the patient
 * was never asked. Intentionally conservative — "none"/"unknown" are kept
 * because they're legitimate answers (e.g. "no medical history").
 */
const NOT_PROVIDED_VALUES = new Set([
  "",
  "not provided",
  "not specified",
  "not asked",
  "none provided",
  "unspecified",
  "n/a",
  "na",
  "—",
  "-",
]);

function isProvided(value: string): boolean {
  return !NOT_PROVIDED_VALUES.has(value.trim().toLowerCase());
}

/** Coerce a perception value (string or array of strings) to trimmed text. */
function asText(v: unknown): string {
  if (Array.isArray(v)) return v.map((x) => String(x)).filter(Boolean).join("; ").trim();
  return String(v ?? "").trim();
}

/**
 * Build the structured perception block from the post-call tool's perception
 * fields. Falls back to the legacy single `perception_notes` blob only when no
 * structured field is present, so updated and not-yet-updated tools both work
 * and we never render the same content twice.
 */
function buildPerception(b: Record<string, unknown>): PerceptionSignals | undefined {
  const environment = asText(b.perception_environment);
  const demeanor = asText(b.perception_demeanor);
  const flags = asText(b.perception_flags);
  const notes = asText(b.perception_notes);

  const signals: PerceptionSignals = {};
  if (environment) signals.environment = environment;
  if (demeanor) signals.demeanor = demeanor;
  if (flags) signals.flags = flags;
  if (notes && !environment && !demeanor && !flags) signals.notes = notes;

  return Object.keys(signals).length ? signals : undefined;
}

function buildReport(b: Record<string, unknown>): IntakeReport {
  const fields = parseJsonArray(b.intake_fields_json)
    .map((x) => {
      const label = String(x.label ?? "");
      const value = String(x.value ?? "");
      return { label, value: isDateOfBirthLabel(label) ? formatDateOfBirth(value) : value };
    })
    .filter((x) => x.label && isProvided(x.value));

  return {
    summary: String(b.summary ?? ""),
    chiefComplaint: b.chief_complaint ? String(b.chief_complaint) : undefined,
    urgencyLevel: b.urgency_level ? String(b.urgency_level) : undefined,
    urgencyRationale: b.urgency_rationale ? String(b.urgency_rationale) : undefined,
    fields: fields.length ? fields : undefined,
    perception: buildPerception(b),
  };
}

function extractReport(conv: VerboseConversation): IntakeReport | null {
  const events = conv.events ?? [];
  // Each attached post-call action emits its own post_call event, so narrow to
  // those first, then prefer the one for our tool — falling back to the latest
  // post-call event when the tool name differs (it can vary per account).
  const postCall = events.filter((e) => e.event_type === POST_CALL_EVENT);
  const event =
    postCall.find((e) => e.properties?.tool_name === TOOL_NAME) ??
    postCall[postCall.length - 1];
  if (!event) return null;
  const props = event.properties ?? {};
  const request = (props.request ?? {}) as { body?: unknown };
  const body = toBodyObject(request.body);
  if (!body) return null;
  return buildReport(body);
}

export function useIntakeReport(conversationId: string | null, enabled: boolean) {
  const [report, setReport] = useState<IntakeReport | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startedAtRef = useRef<number | null>(null);
  // Bumped by retry() to re-run the polling effect against the same
  // conversation — useful when the post-call tool hasn't landed in time.
  const [attempt, setAttempt] = useState(0);

  /** Re-pull the conversation and restart the poll window from scratch. */
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!enabled || !conversationId) return;
    let cancelled = false;
    let timer: number | undefined;
    startedAtRef.current = Date.now();
    setIsLoading(true);
    setError(null);

    const poll = async () => {
      try {
        const conv = await apiGet<VerboseConversation>(
          `/api/conversation/get?conversation_id=${encodeURIComponent(conversationId)}`
        );
        if (cancelled) return;
        const result = extractReport(conv);
        if (result) {
          setReport(result);
          setIsLoading(false);
          return;
        }
      } catch (err) {
        console.warn("[useIntakeReport] poll failed:", err);
      }
      if (cancelled) return;
      if (Date.now() - (startedAtRef.current ?? 0) >= MAX_WAIT_MS) {
        setIsLoading(false);
        setError("The summary is taking longer than expected to generate.");
        return;
      }
      timer = window.setTimeout(poll, POLL_INTERVAL_MS);
    };

    poll();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [conversationId, enabled, attempt]);

  return { report, isLoading, error, retry };
}
