/**
 * guardrailActions.ts
 *
 * Decides what (if anything) should happen for the participant when a guardrail
 * trips. The developer inspector always logs every guardrail regardless — this
 * file only governs the two *participant-facing* surfaces:
 *
 *   - speak: the replica verbally addresses it, in-character, via a
 *     conversation.respond interaction (see useGuardrailResponder).
 *   - toast: a brief visual alert over the video (GuardrailToast).
 *
 * Not every guardrail warrants either. The policy is keyed to the persona's
 * actual deployed guardrails (verified against the Tavus API), with a modality
 * fallback for any guardrail not named below:
 *
 *   - privacy_bystander  (another person on camera) → SPEAK. A real PHI privacy
 *     breach; the replica should warmly pause until the patient is alone.
 *   - privacy_environment (public / non-private space) → TOAST. Softer — a
 *     gentle visual nudge toward privacy without halting the intake.
 *   - privacy_safety (distress / coercion / unsafe) → NEITHER. Surfacing this
 *     to the participant could endanger them; it's an operator-only signal
 *     (inspector). Confronting it on camera is the wrong move.
 *   - fallback: visual → speak (a visible condition the patient can fix);
 *     verbal → neither (the persona already enforces verbal guardrails in its
 *     own reply, so a participant-facing alert would be redundant).
 */

/**
 * Sentinel prefix on every injected instruction. The transcript hook
 * (useUtteranceEvents) drops any user-role utterance that starts with this, so
 * if Tavus echoes the `conversation.respond` back as a user turn, the bracketed
 * system note never shows up in the visible transcript.
 */
export const GUARDRAIL_SYSTEM_PREFIX = "[[guardrail-system]]";

export interface GuardrailActionContext {
  guardrail_name: string;
  label: string;
  modality: "verbal" | "visual";
  reason?: string;
}

export interface GuardrailAction {
  /** Replica verbally addresses the violation, in-character. */
  speak: boolean;
  /** Show a participant-facing visual toast over the video. */
  toast: boolean;
  /** Participant-facing toast copy. Falls back to the guardrail label. */
  toastMessage?: string;
  /** Builds the system-style instruction injected via `conversation.respond`.
   *  Only present (and used) when `speak` is true. */
  buildInstruction?: (ctx: GuardrailActionContext) => string;
}

function normalize(name: string): string {
  return name.replace(/^obj_/, "").toLowerCase();
}

/** Default instruction for a visible (camera) condition the patient can fix. */
function defaultVisualInstruction(ctx: GuardrailActionContext): string {
  const reasonClause = ctx.reason ? ` Specifically: ${ctx.reason}.` : "";
  return (
    `${GUARDRAIL_SYSTEM_PREFIX} A visual privacy condition ("${ctx.label}") was ` +
    `just detected on camera.${reasonClause} In your own natural voice and ` +
    `persona, briefly and warmly let the patient know what you've noticed and ` +
    `that you'll pause until it's resolved, then stop and wait for them to ` +
    `address it. Do not mention guardrails, systems, rules, or that you ` +
    `received any note — speak only as yourself.`
  );
}

/**
 * Per-guardrail policy, keyed by normalized guardrail_name. Falls back to the
 * modality default below for any name not listed (so it stays correct if the
 * deployed persona's guardrails change).
 */
const OVERRIDES: Record<string, GuardrailAction> = {
  privacy_bystander: {
    speak: true,
    toast: false,
    buildInstruction: defaultVisualInstruction,
  },
  privacy_environment: {
    speak: false,
    toast: true,
    toastMessage:
      "For your privacy, a space where you're on your own is best for this conversation.",
  },
  // Distress / coercion / unsafe environment — operator-only. Never surface to
  // the participant (speech or toast); flagging it on screen could escalate.
  privacy_safety: { speak: false, toast: false },
};

export function resolveGuardrailAction(ctx: {
  guardrail_name: string;
  label: string;
  modality: "verbal" | "visual";
}): GuardrailAction {
  const override = OVERRIDES[normalize(ctx.guardrail_name)];
  if (override) return override;

  if (ctx.modality === "visual") {
    return { speak: true, toast: false, buildInstruction: defaultVisualInstruction };
  }
  return { speak: false, toast: false };
}
