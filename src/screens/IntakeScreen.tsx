/**
 * IntakeScreen.tsx
 *
 * Live intake session — replica video sits inside a clean live-frame wrapper.
 * Top bar (status pill + live timer + Exit) sits above. Beneath the video:
 * the dark Developer Inspector with live Raven visual/audio awareness.
 * Captions / text input / live transcript are housed in the TranscriptPanel
 * side panel, toggled via the CC button in the call control bar.
 *
 * Mutes the user mic during INTRO (greeting), unmutes on COLLECTING.
 *
 * Consumed by: App.tsx
 */

import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useDaily } from "@daily-co/daily-react";
import type { DailyCall } from "@daily-co/daily-js";
import { VideoProvider } from "@/components/video/VideoProvider";
import SampleAnswers from "../../persona/sample_answers.json";
import { ConversationView } from "@/components/video/ConversationView";
import { InteractionBus } from "@/components/video/InteractionBus";
import { MagicCanvas } from "@/components/cvi/components/magic-canvas";
import { TranscriptPanel } from "@/components/intake/TranscriptPanel";
import { GuardrailToast } from "@/components/intake/GuardrailToast";
import { CallControlBar } from "@/components/intake/CallControlBar";
import { FloatingInspector } from "@/components/layout/FloatingInspector";
import type { InspectorObjective } from "@/components/inspector/DeveloperInspector";
import { ObjectiveProgressBar } from "@/components/intake/ObjectiveProgressBar";

import { useIsMobile } from "@/hooks/useIsMobile";
import { useObjectiveEvents } from "@/hooks/useObjectiveEvents";
import { usePerceptionAnalysis } from "@/hooks/usePerceptionAnalysis";
import { useGuardrailEvents } from "@/hooks/useGuardrailEvents";
import { useGuardrailResponder } from "@/hooks/useGuardrailResponder";
import { useToolCallEvents } from "@/hooks/useToolCallEvents";
import { useUtteranceEvents } from "@/hooks/useUtteranceEvents";
import { useSpeakingState } from "@/hooks/useSpeakingState";
import { useElapsedTime } from "@/hooks/useElapsedTime";
import { useEventLog } from "@/hooks/useEventLog";
import type { TavusEvent } from "@/types/events";
import type {
  ExperiencePhase,
  GuardrailDefinition,
  ObjectiveProgress,
  PerceptionObservation,
  PersonaLayers,
  PersonaTool,
  ToolCallRecord,
  Utterance,
} from "@/types/experience";

/** Hard cap on call length, in seconds. Mirrors the `max_call_duration` sent
 *  to Tavus on conversation creation so the client-side auto-leave fires at
 *  the same moment the server force-ends the call. */
const MAX_CALL_DURATION_SECONDS = 600;

/**
 * Tiny bridge component that lives inside <VideoProvider> so it can call
 * useDaily(), and reports the active Daily client back to IntakeScreen
 * via a callback. Lets us trigger `conversation.respond` from outside the
 * provider tree (e.g. the floating dev inspector button).
 */
function DailyClientBinder({ onClient }: { onClient: (d: DailyCall | null) => void }) {
  const daily = useDaily();
  const ref = useRef(onClient);
  ref.current = onClient;
  useEffect(() => {
    ref.current(daily ?? null);
  }, [daily]);
  return null;
}

function GreetingMute({ phase }: { phase: ExperiencePhase }) {
  const daily = useDaily();
  const hasUnmutedRef = useRef(false);

  useEffect(() => {
    if (!daily) return;
    if (phase === "INTRO") {
      daily.setLocalAudio(false);
    } else if (phase === "COLLECTING" && !hasUnmutedRef.current) {
      hasUnmutedRef.current = true;
      daily.setLocalAudio(true);
    }
  }, [daily, phase]);

  return null;
}

/** Max time (ms) to wait for Raven perception data after ending the conversation. */
const PERCEPTION_WAIT_MS = 5000;

interface IntakeScreenProps {
  conversationUrl: string;
  conversationId: string | null;
  phase: ExperiencePhase;
  objectives: ObjectiveProgress[];
  guardrails: GuardrailDefinition[];
  /** Combined + deduped tool list (llm + visual + audio) from the persona. */
  tools: PersonaTool[];
  /** Persona perception_model — drives the PERCEPTION header label. */
  perceptionModel: string | null;
  /** Persona layer info — surfaced in the inspector's LAYERS strip. */
  layers: PersonaLayers;
  currentObjectiveIndex: number;
  progress: { completed: number; total: number };
  onObjectiveActivated: (name: string) => void;
  onObjectiveCompleted: (name: string, outputs: Record<string, string>) => void;
  onLeave: (
    observations: PerceptionObservation[],
    toolCalls: ToolCallRecord[],
    capturedToolNames: string[],
    utterances: Utterance[],
  ) => void;
  onEndConversation: () => void;
  selectedCameraId?: string | null;
  selectedMicId?: string | null;
  selectedSpeakerId?: string | null;
}

export function IntakeScreen({
  conversationUrl,
  conversationId,
  phase,
  objectives,
  guardrails,
  tools,
  perceptionModel,
  layers,
  currentObjectiveIndex,
  onObjectiveActivated,
  onObjectiveCompleted,
  onLeave,
  onEndConversation,
  selectedCameraId,
  selectedMicId,
  selectedSpeakerId,
}: IntakeScreenProps) {
  const isMobile = useIsMobile();
  const { handleEvent: handleObjectiveEvent } = useObjectiveEvents(
    onObjectiveActivated,
    onObjectiveCompleted
  );
  const { observations, handleEvent: handlePerceptionEvent } = usePerceptionAnalysis();
  const guardrailConfigs = useMemo(
    () =>
      guardrails.map((g) => ({
        guardrail_name: g.guardrail_name,
        modality: (g.modality === "visual" ? "visual" : "verbal") as "visual" | "verbal",
      })),
    [guardrails]
  );
  // Daily client lives inside <VideoProvider>; a binder component in the tree
  // populates this ref so we can send interactions from outside the provider.
  // Shared by the guardrail responder and the dev "inject answer" affordance.
  const dailyRef = useRef<DailyCall | null>(null);
  // When an actionable guardrail trips, prompt the replica to address it
  // in-character via conversation.respond (see useGuardrailResponder).
  const respondToViolation = useGuardrailResponder(dailyRef, conversationId);
  const {
    guardrails: guardrailStatuses,
    handleEvent: handleGuardrailEvent,
    toastMessage,
    dismissToast,
  } = useGuardrailEvents(guardrailConfigs, { onViolation: respondToViolation });
  const {
    capturedToolNames,
    toolCalls,
    toolStats,
    handleEvent: handleToolCallTrackingEvent,
  } = useToolCallEvents();
  const {
    captions,
    latestVisualAnalysis,
    latestAudioAnalysis,
    awarenessObservations,
    handleEvent: handleUtteranceEvent,
    appendUserText,
  } = useUtteranceEvents();
  // Live State vitals strip — who's speaking + elapsed call time.
  const { speaker, handleEvent: handleSpeakingEvent } = useSpeakingState();
  // Live CVI event log — feeds the developer panel's "Events" console tab.
  const { events, handleEvent: handleEventLog, clear: clearEvents } = useEventLog();
  const [captionsOpen, setCaptionsOpen] = useState(false);
  const handleToggleCaptions = useCallback(
    () => setCaptionsOpen((prev) => !prev),
    []
  );
  const handleCloseCaptions = useCallback(() => setCaptionsOpen(false), []);

  // --- Inject Sample answer (dev-only demo affordance) ---
  // Reuses `dailyRef` (declared above, shared with the guardrail responder).
  const SampleAnswerData = (SampleAnswers as { data: Record<string, string> }).data;

  /** Try a few key variations so the JSON works whether the persona uses
   *  `greeting` / `obj_greeting` / etc. */
  const lookupSample = useCallback(
    (objectiveName: string | undefined): string | null => {
      if (!objectiveName) return null;
      const candidates = [
        objectiveName,
        objectiveName.replace(/^obj_/, ""),
        `obj_${objectiveName}`,
        objectiveName.toLowerCase(),
      ];
      for (const key of candidates) {
        if (SampleAnswerData[key]) return SampleAnswerData[key];
      }
      return null;
    },
    [SampleAnswerData]
  );

  const handleInjectAnswer = useCallback(() => {
    if (!dailyRef.current || !conversationId) {
      console.warn(
        "[InjectAnswer] no daily client / conversation_id yet — call may still be connecting"
      );
      return;
    }
    const objectiveName = objectives[currentObjectiveIndex]?.objective_name;
    const answer = lookupSample(objectiveName);
    if (!answer) {
      console.warn("[InjectAnswer] no sample answer for active objective.");
      return;
    }
    try {
      dailyRef.current.sendAppMessage(
        {
          message_type: "conversation",
          event_type: "conversation.respond",
          conversation_id: conversationId,
          properties: { text: answer },
        },
        "*"
      );
      // Render the message instantly (optimistic). Tavus echoes the
      // `conversation.respond` back through the user utterance stream; that
      // echo adopts this optimistic row instead of duplicating it.
      appendUserText(answer);
    } catch (err) {
      console.warn("[InjectAnswer] sendAppMessage failed:", err);
    }
  }, [
    conversationId,
    objectives,
    currentObjectiveIndex,
    lookupSample,
    SampleAnswerData,
    appendUserText,
  ]);

  // Leave flow: end conversation, wait briefly for perception, then transition.
  const [isLeaving, setIsLeaving] = useState(false);
  // Set when the replica fires the `end_conversation` tool. We don't tear the
  // call down immediately — the tool call typically arrives while Jolene's
  // closing line is still being spoken — so a separate effect waits for her to
  // finish before leaving.
  const [endRequested, setEndRequested] = useState(false);
  const hasLeftRef = useRef(false);
  const onLeaveRef = useRef(onLeave);
  onLeaveRef.current = onLeave;
  // Tool calls are read inside the leave-completion effect via a ref so the
  // effect doesn't re-fire (and reset its 5s timer) on every captured tool.
  const toolCallsRef = useRef(toolCalls);
  toolCallsRef.current = toolCalls;
  const capturedToolNamesRef = useRef(capturedToolNames);
  capturedToolNamesRef.current = capturedToolNames;
  // Mirror the latest captured utterances into a ref so the leave-effect can
  // forward them at leave-time without re-firing on every new caption chunk.
  const utterancesRef = useRef<Utterance[]>(captions);
  utterancesRef.current = captions;
  // Same trick for live Raven awareness observations — they accumulate
  // throughout the call but we only want to forward the final list when
  // we leave, without retriggering the effect.
  const awarenessObservationsRef = useRef<PerceptionObservation[]>(awarenessObservations);
  awarenessObservationsRef.current = awarenessObservations;

  const initiateLeave = useCallback(() => {
    if (isLeaving) return;
    setIsLeaving(true);
    onEndConversation();
  }, [isLeaving, onEndConversation]);

  // Elapsed call time for the vitals strip — freezes once the leave flow starts.
  const elapsedSeconds = useElapsedTime(!isLeaving);

  // 10-minute call cap. Starts ticking when this screen mounts with a valid
  // `conversationUrl` (App.tsx only mounts IntakeScreen once the URL is ready,
  // so this matches the moment the user actually enters the call) and triggers
  // a graceful leave when the cap is hit. Tavus also enforces the cap server
  // side via `max_call_duration` — this just keeps the client honest.
  useEffect(() => {
    if (!conversationUrl) return;
    if (isLeaving) return;
    const startedAt = Date.now();
    const id = window.setInterval(() => {
      if (Math.floor((Date.now() - startedAt) / 1000) >= MAX_CALL_DURATION_SECONDS) {
        window.clearInterval(id);
        initiateLeave();
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [conversationUrl, isLeaving, initiateLeave]);

  useEffect(() => {
    if (!isLeaving || hasLeftRef.current) return;

    // Prefer the structured end-of-call Raven analysis when it arrives.
    // Fall back to the in-call awareness observations we accumulated from
    // user utterance events — this is what populates the report's
    // perception section for personas configured with
    // `visual_awareness_queries` but no `perception_analysis_queries`.
    const resolveObservations = () =>
      observations.length > 0 ? observations : awarenessObservationsRef.current;

    if (observations.length > 0) {
      hasLeftRef.current = true;
      onLeaveRef.current(
        resolveObservations(),
        toolCallsRef.current,
        capturedToolNamesRef.current,
        utterancesRef.current,
      );
      return;
    }

    const timer = setTimeout(() => {
      if (!hasLeftRef.current) {
        hasLeftRef.current = true;
        onLeaveRef.current(
          resolveObservations(),
          toolCallsRef.current,
          capturedToolNamesRef.current,
          utterancesRef.current,
        );
      }
    }, PERCEPTION_WAIT_MS);

    return () => clearTimeout(timer);
  }, [isLeaving, observations]);

  // When the persona's final objective auto-completes (the `confirmation`
  // objective, marked complete by the LLM once the user verbally confirms),
  // gracefully wrap up the call. The persona is also told to fire the
  // `end_conversation` tool here, but tool-calling at end-of-call is not 100%
  // reliable — so this auto-leave is a backstop. We only arm the timer while
  // nobody is speaking, and it resets the moment Jolene or the patient talks
  // again (the effect re-runs on every `speaker` change), so the full outro
  // finishes before we tear down the call instead of being cut off mid-sentence.
  const allObjectivesDone =
    objectives.length > 0 && objectives.every((o) => o.completed);
  useEffect(() => {
    if (!allObjectivesDone || isLeaving) return;
    // Someone is still talking — don't arm the leave timer yet.
    if (speaker !== "silence") return;
    const timer = setTimeout(() => initiateLeave(), 15000);
    return () => clearTimeout(timer);
  }, [allObjectivesDone, isLeaving, speaker, initiateLeave]);

  // When the replica fires `end_conversation`, leave once it has stopped
  // speaking (so the closing line plays in full), but no later than a hard cap
  // so an explicit end can never hang the call.
  useEffect(() => {
    if (!endRequested || isLeaving) return;
    const grace = speaker === "silence" ? 2500 : 12000;
    const timer = setTimeout(() => initiateLeave(), grace);
    return () => clearTimeout(timer);
  }, [endRequested, isLeaving, speaker, initiateLeave]);

  const handleToolCallEvent = useCallback(
    (event: TavusEvent) => {
      if (event.event_type !== "conversation.tool_call") return;
      const name = (event.properties as { name?: string }).name;
      if (name === "end_conversation") {
        setEndRequested(true);
      }
    },
    []
  );

  const handlers = useMemo(
    () => [
      handleObjectiveEvent,
      handlePerceptionEvent,
      handleToolCallEvent,
      handleGuardrailEvent,
      handleToolCallTrackingEvent,
      handleUtteranceEvent,
      handleSpeakingEvent,
      handleEventLog,
    ],
    [
      handleObjectiveEvent,
      handlePerceptionEvent,
      handleToolCallEvent,
      handleGuardrailEvent,
      handleToolCallTrackingEvent,
      handleUtteranceEvent,
      handleSpeakingEvent,
      handleEventLog,
    ]
  );

  const formatClock = (ms?: number): string | undefined => {
    if (!ms) return undefined;
    const d = new Date(ms);
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };

  const inspectorObjectives: InspectorObjective[] = objectives.map((o, i) => {
    const status: InspectorObjective["status"] = o.completed
      ? "done"
      : i === currentObjectiveIndex
        ? "active"
        : o.activated && currentObjectiveIndex >= 0 && i < currentObjectiveIndex
          ? "done"
          : "pending";
    return {
      label: o.label,
      objectiveName: o.objective_name,
      status,
      // Only show a real completion time. An objective's activation instant
      // equals the previous objective's completion instant (one ends as the
      // next begins), so stamping active rows — or done rows that lack a real
      // completion event — with `activatedAt` made adjacent rows read as the
      // same time. Rows without a genuine `completedAt` show no timestamp.
      timestamp: o.completedAt ? formatClock(o.completedAt) : undefined,
    };
  });

  return (
    <div className="theme-light live-shell">
      <div className="live-content" style={{ animation: "fadeInUp 400ms ease both" }}>
        <ObjectiveProgressBar objectives={inspectorObjectives} />
        <div className="live-frame">
          {/* Video + transcript row. The VideoProvider must wrap BOTH the
              video and the TranscriptPanel because TranscriptPanel uses
              `useDaily()` to send `conversation.respond` messages. When the
              transcript is open, the video shrinks (flex: 1) and the panel
              sits beside it in flow at 340px wide. */}
          <VideoProvider>
            <DailyClientBinder
              onClient={(d) => {
                dailyRef.current = d;
              }}
            />
            {/* Magic Canvas: renders persona-driven interactive cards (input,
                calendar, question) as a fixed overlay over the call. Mounted
                inside VideoProvider so its useDailyEvent/useAppMessage hooks
                share the live call object. Cards are driven by the persona's
                canvas_show_* tools (magic_canvas skill) and rendered by the
                SDK's default Tavus-served cards. */}
            <MagicCanvas
              onError={(event) =>
                console.warn("[MagicCanvas] error", event.code, event.message)
              }
            />
            <div
              style={{
                display: "flex",
                // Mobile stacks the transcript under the video as a bottom
                // sheet; desktop keeps it beside the video in a row.
                flexDirection: isMobile ? "column" : "row",
                width: "100%",
                height: "100%",
                // Transparent so the white gutter — not a black fill — shows in
                // the gap the transcript panel leaves beside the dev inspector.
                background: "transparent",
                overflow: "hidden",
              }}
            >
              {/* Video area — keeps its own positioning context so the
                  picture-in-picture self-view stays anchored to the video,
                  not to the wrapper row. */}
              <div
                style={{
                  position: "relative",
                  flex: "1 1 auto",
                  minWidth: 0,
                  // minHeight:0 lets the video shrink when the transcript
                  // bottom sheet claims part of the column on mobile.
                  minHeight: 0,
                  height: isMobile ? "auto" : "100%",
                  width: "auto",
                }}
              >
                <ConversationView
                  conversationUrl={conversationUrl}
                  onLeave={initiateLeave}
                  videoDeviceId={selectedCameraId ?? null}
                  audioDeviceId={selectedMicId ?? null}
                  speakerDeviceId={selectedSpeakerId ?? null}
                >
                  <InteractionBus handlers={handlers} />
                  <GreetingMute phase={phase} />
                  <GuardrailToast message={toastMessage} onDismiss={dismissToast} />
                  <CallControlBar
                    onEndCall={initiateLeave}
                    captionsOpen={captionsOpen}
                    onToggleCaptions={handleToggleCaptions}
                    endLabel="End intake"
                  />
                </ConversationView>
                {isLeaving && (
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      background: "var(--color-background-dark)",
                      color: "#FFFFFF",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontFamily: "var(--font-family-base)",
                      fontSize: 14,
                      letterSpacing: "var(--letter-spacing-body)",
                      zIndex: 5,
                    }}
                    aria-live="polite"
                  >
                    Wrapping up your intake…
                  </div>
                )}
              </div>

              {/* Transcript panel sits beside the video when open. Reads
                  live captions from `useUtteranceEvents` — the replica
                  path uses `conversation.utterance.streaming` and the
                  user path now uses Daily-native transcription events. */}
              {captionsOpen && (
                <TranscriptPanel
                  captions={captions}
                  conversationId={conversationId}
                  onClose={handleCloseCaptions}
                  onUserTextSent={appendUserText}
                />
              )}
            </div>
          </VideoProvider>
        </div>

        <FloatingInspector
          objectives={inspectorObjectives}
          guardrails={guardrailStatuses}
          tools={tools}
          toolStats={toolStats}
          perceptionModel={perceptionModel}
          layers={layers}
          status={isLeaving ? "shutting-down" : "active"}
          elapsedSeconds={elapsedSeconds}
          speaker={speaker}
          conversationId={conversationId}
          visualAnalysis={latestVisualAnalysis}
          audioAnalysis={latestAudioAnalysis}
          callActive={true}
          onInjectAnswer={handleInjectAnswer}
          events={events}
          onClearEvents={clearEvents}
        />
      </div>

    </div>
  );
}
