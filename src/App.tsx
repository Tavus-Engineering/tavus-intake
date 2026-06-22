/**
 * App.tsx
 *
 * Root application component. Manages the intake FSM and renders
 * the appropriate screen based on the current phase.
 *
 * Flow: LOBBY → INTRO → COLLECTING → RESULTS
 *
 * The app boots directly into the LobbyScreen and kicks off conversation
 * creation in the background.
 *
 * persona_id comes from the single preset in presets.config.json.
 */

import { useCallback, useEffect, useState } from "react";
import { LobbyScreen } from "@/screens/LobbyScreen";
import { IntakeScreen } from "@/screens/IntakeScreen";
import { ResultsScreen } from "@/screens/ResultsScreen";
import { ReportScreen } from "@/screens/ReportScreen";
import { Spinner } from "@/components/ui/Spinner";
import { useConversation } from "@/hooks/useConversation";
import { useExperienceState } from "@/hooks/useExperienceState";
import { useIntakeReport } from "@/hooks/useIntakeReport";
import { usePersonaObjectives } from "@/hooks/usePersonaObjectives";
import { usePersonaGuardrails } from "@/hooks/usePersonaGuardrails";
import { usePersonaTools } from "@/hooks/usePersonaTools";
import { presetsConfig } from "@/lib/config/loader";
import type {
  PerceptionObservation,
  PersonaTool,
  ToolCallRecord,
  Utterance,
} from "@/types/experience";

const INTAKE_PRESET = presetsConfig.presets[0];

export function App() {
  const conversation = useConversation();
  const { objectives: personaObjectives } = usePersonaObjectives(INTAKE_PRESET.persona_id || undefined);
  const { guardrails: personaGuardrails } = usePersonaGuardrails(INTAKE_PRESET.persona_id || undefined);
  const {
    llmTools,
    visualTools,
    audioTools,
    perceptionModel,
    layers,
  } = usePersonaTools(INTAKE_PRESET.persona_id || undefined);
  const experience = useExperienceState(personaObjectives);

  // Once the session ends (RESULTS), poll the conversation for the post-call
  // intake-report tool's output. `showReport` toggles between the thank-you
  // card and the full summary — both live inside the RESULTS phase.
  const [showReport, setShowReport] = useState(false);
  const intakeReport = useIntakeReport(
    conversation.conversationId,
    experience.phase === "RESULTS"
  );

  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const [selectedMicId, setSelectedMicId] = useState<string | null>(null);
  const [selectedSpeakerId, setSelectedSpeakerId] = useState<string | null>(null);

  const tools: PersonaTool[] = (() => {
    const seen = new Set<string>();
    const out: PersonaTool[] = [];
    for (const t of [...llmTools, ...visualTools, ...audioTools]) {
      if (seen.has(t.name)) continue;
      seen.add(t.name);
      out.push(t);
    }
    return out;
  })();

  // Fresh demo run starts with a clean perception history — the previous
  // run's sessionStorage entries are cleared on mount (this used to live on
  // the now-removed WelcomeScreen).
  useEffect(() => {
    try {
      sessionStorage.removeItem("medical-intake.perception-history");
    } catch {
      /* ignore */
    }
  }, []);

  // Conversation creation kicks off as soon as the app boots into the lobby.
  // Guarded so it only ever runs once per session even if the user navigates
  // back to LOBBY via the browser back button.
  useEffect(() => {
    if (
      experience.phase === "LOBBY" &&
      !conversation.conversationUrl &&
      !conversation.isCreating &&
      !conversation.error
    ) {
      conversation.create(
        INTAKE_PRESET.title,
        INTAKE_PRESET.persona_id || undefined,
        INTAKE_PRESET.replica_id || undefined
      );
    }
  }, [experience.phase, conversation]);

  const handleJoinIntake = useCallback(() => {
    experience.goToIntake();
  }, [experience]);

  const handleLeave = useCallback(
    (
      observations: PerceptionObservation[],
      toolCalls: ToolCallRecord[],
      capturedToolNames: string[],
      utterances: Utterance[],
    ) => {
      experience.finishSession(observations, toolCalls, capturedToolNames, utterances);
    },
    [experience]
  );

  switch (experience.phase) {
    case "LOBBY":
      return (
        <LobbyScreen
          isCreating={conversation.isCreating}
          error={conversation.error}
          onJoin={handleJoinIntake}
          selectedCameraId={selectedCameraId}
          selectedMicId={selectedMicId}
          selectedSpeakerId={selectedSpeakerId}
          onSelectCamera={setSelectedCameraId}
          onSelectMic={setSelectedMicId}
          onSelectSpeaker={setSelectedSpeakerId}
        />
      );

    case "INTRO":
    case "COLLECTING":
      if (!conversation.conversationUrl) {
        return (
          <div className="spinner-center">
            <Spinner size={32} />
          </div>
        );
      }
      return (
        <IntakeScreen
          conversationUrl={conversation.conversationUrl}
          conversationId={conversation.conversationId}
          phase={experience.phase}
          objectives={experience.objectives}
          guardrails={personaGuardrails}
          tools={tools}
          perceptionModel={perceptionModel}
          layers={layers}
          currentObjectiveIndex={experience.currentObjectiveIndex}
          progress={experience.progress}
          onObjectiveActivated={experience.activateObjective}
          onObjectiveCompleted={experience.completeObjective}
          onLeave={handleLeave}
          onEndConversation={conversation.end}
          selectedCameraId={selectedCameraId}
          selectedMicId={selectedMicId}
          selectedSpeakerId={selectedSpeakerId}
        />
      );

    case "RESULTS":
      if (!experience.sessionResult) {
        return (
          <div className="spinner-center">
            <Spinner size={32} />
          </div>
        );
      }
      if (showReport) {
        return (
          <ReportScreen
            report={intakeReport.report}
            isLoading={intakeReport.isLoading}
            error={intakeReport.error}
            onBack={() => setShowReport(false)}
            onRetry={intakeReport.retry}
          />
        );
      }
      return (
        <ResultsScreen
          onViewReport={() => setShowReport(true)}
          reportStatus={
            intakeReport.report
              ? "ready"
              : intakeReport.error
                ? "error"
                : "loading"
          }
        />
      );
  }
}
