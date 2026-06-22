/**
 * useExperienceState.ts
 *
 * Derives the intake FSM from objective progress. Manages transitions:
 *   WELCOME → LOBBY → INTRO → COLLECTING → RESULTS
 *
 * Objectives are pre-loaded from the Tavus API (persona → objectives_id → objectives).
 * Tavus events (activated/completed) update progress. Unknown objectives are added dynamically.
 *
 * Consumed by: App.tsx (routing), IntakeScreen, ResultsScreen
 */

import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import type {
  ExperiencePhase,
  ObjectiveProgress,
  SessionResult,
  PerceptionObservation,
  ToolCallRecord,
  Utterance,
} from "@/types/experience";
import type { PersonaObjective } from "@/lib/tavus/fetchObjectives";

const PHASE_TO_HASH: Record<ExperiencePhase, string> = {
  WELCOME: "",
  LOBBY: "lobby",
  INTRO: "intake",
  COLLECTING: "intake",
  RESULTS: "results",
};

const HASH_TO_PHASE: Record<string, ExperiencePhase> = {
  "": "LOBBY",
  welcome: "LOBBY",
  lobby: "LOBBY",
  intake: "INTRO",
  results: "RESULTS",
};

function getPhaseFromHash(): ExperiencePhase {
  const hash = window.location.hash.replace("#", "");
  return HASH_TO_PHASE[hash] ?? "LOBBY";
}

/** Humanize an objective_name for display. */
function humanize(name: string): string {
  return name
    .replace(/^obj_/, "")
    .replace(/^intake_/, "")
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/**
 * Compare two objective_names tolerantly. Some personas surface events as
 * `intro` while the API returns `obj_intro` (or vice versa). Normalize both
 * sides before matching so we update the existing row instead of appending
 * a duplicate.
 */
function objectiveKey(name: string): string {
  return name.replace(/^obj_/, "").replace(/^intake_/, "").toLowerCase();
}

function objectiveMatches(a: string, b: string): boolean {
  return objectiveKey(a) === objectiveKey(b);
}

export function useExperienceState(personaObjectives: PersonaObjective[] | null) {
  const [phase, setPhaseRaw] = useState<ExperiencePhase>(getPhaseFromHash);
  const [objectives, setObjectives] = useState<ObjectiveProgress[]>([]);
  const [perceptionObservations, setPerceptionObservations] = useState<
    PerceptionObservation[]
  >([]);
  const [toolCalls, setToolCalls] = useState<ToolCallRecord[]>([]);
  const [capturedToolNames, setCapturedToolNames] = useState<string[]>([]);
  const [utterances, setUtterances] = useState<Utterance[]>([]);

  // Track whether the phase change came from popstate (back/forward) to avoid double-pushing
  const isPopstateRef = useRef(false);

  // Flips true the first time `finishSession` is called. Used to gate
  // sessionResult without putting `phase` in its useMemo deps (see below).
  const hasFinishedRef = useRef(false);

  const setPhase = useCallback((newPhase: ExperiencePhase) => {
    setPhaseRaw((prev) => {
      if (prev === newPhase) return prev;
      if (!isPopstateRef.current) {
        const hash = PHASE_TO_HASH[newPhase];
        window.history.pushState({ phase: newPhase }, "", hash ? `#${hash}` : window.location.pathname);
      }
      isPopstateRef.current = false;
      return newPhase;
    });
  }, []);

  useEffect(() => {
    const onPopState = (e: PopStateEvent) => {
      const targetPhase: ExperiencePhase = e.state?.phase ?? getPhaseFromHash();
      // Block back/forward into the live call — there's no conversation_url
      // when entering this way, which would leave the user staring at a spinner.
      if (targetPhase === "INTRO" || targetPhase === "COLLECTING") return;
      isPopstateRef.current = true;
      setPhase(targetPhase);
    };
    window.addEventListener("popstate", onPopState);
    window.history.replaceState({ phase: getPhaseFromHash() }, "");
    return () => window.removeEventListener("popstate", onPopState);
  }, [setPhase]);

  const lastPersonaRef = useRef<PersonaObjective[] | null>(null);
  useEffect(() => {
    if (personaObjectives && personaObjectives.length > 0 && personaObjectives !== lastPersonaRef.current) {
      lastPersonaRef.current = personaObjectives;
      setObjectives(
        personaObjectives.map((o) => ({
          objective_name: o.objective_name,
          label: o.label,
          completed: false,
          activated: false,
          // Declared expected-field schema from the persona (Tavus API).
          expectedVariables: o.output_variables,
        }))
      );
    }
  }, [personaObjectives]);

  const currentObjectiveIndex = useMemo(() => {
    // Prefer the most recently activated objective that hasn't completed
    // yet — Tavus sometimes activates the next objective before the
    // previous one's `completed` event fires.
    for (let i = objectives.length - 1; i >= 0; i--) {
      if (objectives[i].activated && !objectives[i].completed) return i;
    }
    return objectives.findIndex((o) => !o.completed);
  }, [objectives]);

  const currentObjective = useMemo(
    () => (currentObjectiveIndex >= 0 ? objectives[currentObjectiveIndex] : null),
    [objectives, currentObjectiveIndex]
  );

  const progress = useMemo(() => {
    const completed = objectives.filter((o) => o.completed).length;
    return { completed, total: objectives.length };
  }, [objectives]);

  const goToWelcome = useCallback(() => setPhase("WELCOME"), [setPhase]);

  const goToLobby = useCallback(() => {
    setPhase("LOBBY");
  }, [setPhase]);

  const goToIntake = useCallback(() => setPhase("INTRO"), [setPhase]);

  const activateObjective = useCallback((objectiveName: string) => {
    const now = Date.now();
    setObjectives((prev) => {
      const exists = prev.some((o) => objectiveMatches(o.objective_name, objectiveName));
      if (exists) {
        // Mark the existing entry as activated so the post-call inspector can
        // distinguish "reached during the call" from "preloaded but never fired".
        // Stamp `activatedAt` once (first activation wins).
        return prev.map((o) =>
          objectiveMatches(o.objective_name, objectiveName)
            ? { ...o, activated: true, activatedAt: o.activatedAt ?? now }
            : o
        );
      }
      return [
        ...prev,
        {
          objective_name: objectiveName,
          label: humanize(objectiveName),
          completed: false,
          activated: true,
          activatedAt: now,
        },
      ];
    });
  }, []);

  const completeObjective = useCallback(
    (objectiveName: string, outputVariables: Record<string, string>) => {
      const now = Date.now();
      setObjectives((prev) => {
        let list = prev;

        if (!list.some((o) => objectiveMatches(o.objective_name, objectiveName))) {
          list = [
            ...list,
            {
              objective_name: objectiveName,
              label: humanize(objectiveName),
              completed: false,
              activated: true,
              activatedAt: now,
            },
          ];
        }

        const updated = list.map((o) =>
          objectiveMatches(o.objective_name, objectiveName)
            ? {
                ...o,
                completed: true,
                activated: true,
                activatedAt: o.activatedAt ?? now,
                completedAt: now,
                output_variables: outputVariables,
              }
            : o
        );

        if (phase === "INTRO") {
          setPhase("COLLECTING");
        }

        return updated;
      });
    },
    [phase, setPhase]
  );

  const finishSession = useCallback(
    (
      observations: PerceptionObservation[],
      capturedToolCalls: ToolCallRecord[],
      firedToolNames: string[],
      capturedUtterances?: Utterance[],
    ) => {
      hasFinishedRef.current = true;
      setPerceptionObservations(observations);
      setToolCalls(capturedToolCalls);
      setCapturedToolNames(firedToolNames);
      setUtterances(capturedUtterances ?? []);
      setPhase("RESULTS");
    },
    [setPhase]
  );

  // `phase` is intentionally NOT in the dep array: the session result is
  // assembled once when the call finishes and must keep a stable reference
  // across re-renders so downstream consumers don't re-fire.
  const sessionResult: SessionResult | null = useMemo(() => {
    if (!hasFinishedRef.current) return null;
    const objectiveOutputs: Record<string, Record<string, string>> = {};
    for (const obj of objectives) {
      if (obj.output_variables) {
        objectiveOutputs[obj.objective_name] = obj.output_variables;
      }
    }
    return {
      objectives,
      perceptionObservations,
      objectiveOutputs,
      toolCalls,
      capturedToolNames,
      utterances,
    };
  }, [perceptionObservations, objectives, toolCalls, capturedToolNames, utterances]);

  return {
    phase,
    objectives,
    currentObjective,
    currentObjectiveIndex,
    progress,
    sessionResult,
    goToWelcome,
    goToLobby,
    goToIntake,
    activateObjective,
    completeObjective,
    finishSession,
  };
}
