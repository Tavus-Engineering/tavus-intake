/**
 * LobbyScreen.tsx
 *
 * Pre-call hair-check + intake intro. Two-column layout:
 *   - Left: welcome label, intake heading, description, CTA
 *   - Right: live camera preview + Camera / Microphone / Speaker selectors
 *
 * Uses navigator.mediaDevices.getUserMedia for the live preview because
 * Daily isn't joined yet — the chosen device IDs bubble up to App so
 * IntakeScreen can apply them to Daily on join.
 *
 * Consumed by: App.tsx
 */

import { useEffect, useRef, useState, useCallback } from "react";
import { Spinner } from "@/components/ui/Spinner";

/**
 * Pixelarticons 2.0 glyphs (from the Alto design system) — 1-bit pixel
 * icons used for the meta row and device list. Rendered with currentColor.
 */
const PIXEL_ICONS: Record<string, { vb: number; d: string }> = {
  clock: { vb: 24, d: "M19 3H5V5H3V19H5V21H19V19H21V5H19V3ZM19 5V19H5V5H19ZM11 7H13V13H17V15L13 15H11V7Z" },
  shield: { vb: 24, d: "M22 2H21.9995H19.9995H4H2V4V14H4V4H19.9995V14H21.9995V4H22V2ZM5.99976 14.0001H3.99976V16.0001H5.99976V14.0001ZM6 16.0001H8V18H10V20H8V18.0001H6V16.0001ZM10 20V22H14V20H15.9995V18H13.9995V20H10ZM19.9995 14.0001H17.9995V16.0001H16V18.0001H18V16.0001H19.9995V14.0001Z" },
  video: { vb: 24, d: "M2 5H4H14H16V7V9H18V7L20 7V5H22L22 19H20V17H18V15H16V17V19H14H4H2V17V7V5ZM4 17H14V7H4V17Z" },
  camera: { vb: 24, d: "M9.00006 3H7.00005V3.00002H7V5.00002V5.00004H4.00024H2.00024V5.00006V6.99999H2V19H2.00024V19V19V21V21H4.00024H20.0002H22.0002H22.0002V21V19V19H22.0002V7.00004H22.0003V5.00004H22.0002H22V4.99999H17.0001V3H17.0001H15.0001H9.00006ZM17.0001 6.99999H17.0003V7.00004H20V19H20.0002V19H4.00024V7.00006H9.00024V7.00004V5.00006V5.00004H9.00006V5.00002H15V6.99999V7.00002H17V7H17.0001V6.99999ZM10.0002 9.00002H14.0002V11H10.0002V9.00002ZM14.0001 15H10.0002V17H14.0002V15H16.0001V11H14.0001V15ZM8 11H10V15H8V11Z" },
  mic: { vb: 20, d: "M13.5283 19.0918H6.46973V17.0713H9.03613V14.377H7.75293V13.0303H5.82812V11.0098H4.54492V4.94922H6.46973V11.0098H7.75293V12.3574H12.2451V11.0098H13.5283V4.94922H15.4531V11.0098H14.1699V13.0303H12.2451V14.377H10.9619V17.0713H13.5283V19.0918ZM11.6035 2.92871H12.2451V8.31641H11.6035V10.3369H8.39453V8.31641H7.75293V2.92871H8.39453V0.908203H11.6035V2.92871Z" },
  volume: { vb: 24, d: "M11 2H9V4H7V6H5V8H3H1V10V14V16H3H5V18H7V20H9V22H11V2ZM7 18V16H5V14H3V10H5V8H7V6H9V18H7ZM13 10H15V14H13V10ZM21 4H19V2H13V4H19V6H21V18H19V20H13V22H19V20H21V18H23V6H21V4ZM19 8H17V6H13V8H17V16H13V18H17V16H19V8Z" },
  chevron: { vb: 24, d: "M7 8H5V10H7V12H9V14H11V16H13V14H15V12H17V10H19V8H17V10H15V12H13V14H11V12H9V10H7V8Z" },
};

function PixelIcon({ name, className }: { name: string; className?: string }) {
  const ic = PIXEL_ICONS[name];
  if (!ic) return null;
  return (
    <svg className={className} viewBox={`0 0 ${ic.vb} ${ic.vb}`} fill="none" aria-hidden="true">
      <path d={ic.d} fill="currentColor" />
    </svg>
  );
}

const DEVICE_ICON: Record<string, string> = {
  Camera: "camera",
  Microphone: "mic",
  Speaker: "volume",
};

interface LobbyScreenProps {
  isCreating: boolean;
  error: string | null;
  onJoin: () => void;
  selectedCameraId: string | null;
  selectedMicId: string | null;
  selectedSpeakerId: string | null;
  onSelectCamera: (deviceId: string) => void;
  onSelectMic: (deviceId: string) => void;
  onSelectSpeaker: (deviceId: string) => void;
}

interface DeviceInfo {
  deviceId: string;
  label: string;
}

type PermissionState = "pending" | "granted" | "denied" | "unavailable";

export function LobbyScreen({
  isCreating,
  error,
  onJoin,
  selectedCameraId,
  selectedMicId,
  selectedSpeakerId,
  onSelectCamera,
  onSelectMic,
  onSelectSpeaker,
}: LobbyScreenProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [permission, setPermission] = useState<PermissionState>("pending");
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [cameras, setCameras] = useState<DeviceInfo[]>([]);
  const [mics, setMics] = useState<DeviceInfo[]>([]);
  const [speakers, setSpeakers] = useState<DeviceInfo[]>([]);
  const [retryNonce, setRetryNonce] = useState(0);

  const supportsSetSinkId =
    typeof HTMLMediaElement !== "undefined" &&
    "setSinkId" in HTMLMediaElement.prototype;

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  /**
   * Hand mic capture off to Daily before navigating to the live screen.
   *
   * The lobby preview requests `{ video: true, audio: true }` so the browser
   * issues a single permission prompt covering both. Once granted, the
   * permission is cached for the page — Daily's subsequent `joinCall` will
   * NOT re-prompt. But we must release the audio track first so Daily can
   * acquire the mic device exclusively. We also stop the video track so
   * the camera LED clears between screens; Daily will re-acquire it on join.
   */
  const handleJoin = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getAudioTracks().forEach((t) => {
        t.stop();
        streamRef.current?.removeTrack(t);
      });
      streamRef.current.getVideoTracks().forEach((t) => {
        t.stop();
        streamRef.current?.removeTrack(t);
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    onJoin();
  }, [onJoin]);

  useEffect(() => {
    let cancelled = false;

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setPermission("unavailable");
      setPermissionError(
        "Your browser doesn't support camera and microphone access."
      );
      return;
    }

    setPermission("pending");
    setPermissionError(null);

    const videoConstraint: MediaTrackConstraints | boolean = selectedCameraId
      ? { deviceId: { exact: selectedCameraId } }
      : true;
    const audioConstraint: MediaTrackConstraints | boolean = selectedMicId
      ? { deviceId: { exact: selectedMicId } }
      : true;

    navigator.mediaDevices
      .getUserMedia({ video: videoConstraint, audio: audioConstraint })
      .then(async (stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        stopStream();
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
        setPermission("granted");

        try {
          const all = await navigator.mediaDevices.enumerateDevices();
          if (cancelled) return;
          const cams = all
            .filter((d) => d.kind === "videoinput")
            .map((d) => ({ deviceId: d.deviceId, label: d.label || "Camera" }));
          const ins = all
            .filter((d) => d.kind === "audioinput")
            .map((d) => ({ deviceId: d.deviceId, label: d.label || "Microphone" }));
          const outs = all
            .filter((d) => d.kind === "audiooutput")
            .map((d) => ({ deviceId: d.deviceId, label: d.label || "Speaker" }));
          setCameras(cams);
          setMics(ins);
          setSpeakers(outs);

          const videoTrack = stream.getVideoTracks()[0];
          const audioTrack = stream.getAudioTracks()[0];
          if (!selectedCameraId) {
            const id = videoTrack?.getSettings().deviceId ?? cams[0]?.deviceId;
            if (id) onSelectCamera(id);
          }
          if (!selectedMicId) {
            const id = audioTrack?.getSettings().deviceId ?? ins[0]?.deviceId;
            if (id) onSelectMic(id);
          }
          if (!selectedSpeakerId && outs[0]) {
            onSelectSpeaker(outs[0].deviceId);
          }
        } catch (err) {
          console.error("[LobbyScreen] enumerateDevices failed:", err);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : String(err ?? "");
        const isPermission =
          err instanceof Error &&
          (err.name === "NotAllowedError" ||
            err.name === "PermissionDeniedError" ||
            err.name === "SecurityError");
        setPermission(isPermission ? "denied" : "unavailable");
        setPermissionError(
          isPermission
            ? "We need camera and microphone access to start the intake."
            : message || "Camera and microphone are unavailable on this device."
        );
      });

    return () => {
      cancelled = true;
      stopStream();
    };
    // NOTE: selectedMicId is intentionally NOT a dependency. The preview only
    // renders video; the chosen mic is just stored and handed to Daily on join.
    // Re-running getUserMedia on a mic change would re-acquire the camera too,
    // flickering/resetting the video. The audio constraint still picks up the
    // current selectedMicId whenever the effect re-runs (camera change / retry).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCameraId, retryNonce]);

  useEffect(() => {
    if (permission === "granted" && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [permission]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !supportsSetSinkId || !selectedSpeakerId) return;
    const v = video as HTMLVideoElement & {
      setSinkId?: (id: string) => Promise<void>;
    };
    v.setSinkId?.(selectedSpeakerId).catch(() => {
      /* user-agent may reject — non-fatal */
    });
  }, [selectedSpeakerId, supportsSetSinkId]);

  const retry = useCallback(() => {
    setPermissionError(null);
    setRetryNonce((n) => n + 1);
  }, []);

  const conversationReady = !isCreating && !error;
  const canJoin = permission === "granted" && conversationReady;

  return (
    <div className="theme-light lobby-shell">
      <div className="lobby-grid" style={{ animation: "fadeInUp 400ms ease both" }}>
        {/* Left column — intro copy + CTA */}
        <section className="lobby-grid__left">
          <div className="lobby-intro">
            <p className="lobby-intro__welcome">Welcome</p>
            <h1 className="lobby-intro__heading">
              Let's get you ready for your visit
            </h1>
            <p className="lobby-intro__desc">
              You'll spend about 5 minutes with Jolene, our intake
              coordinator. She'll ask a few questions to get to know you —
              who you are, what brings you in, your medical history, and your
              consent.
            </p>

            <div className="lobby-meta">
              <span className="lobby-meta__item">
                <PixelIcon name="clock" className="lobby-meta__icon" /> About 5 minutes
              </span>
              <span className="lobby-meta__item">
                <PixelIcon name="shield" className="lobby-meta__icon" /> Private &amp; encrypted
              </span>
              <span className="lobby-meta__item">
                <PixelIcon name="video" className="lobby-meta__icon" /> Voice + video
              </span>
            </div>

            {error && <p className="lobby-error">{error}</p>}

            <div className="lobby-cta-row">
              {isCreating ? (
                <div className="lobby-cta-pending">
                  <Spinner size={14} />
                  <span>Connecting…</span>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn-primary lobby-cta"
                  onClick={handleJoin}
                  disabled={!canJoin}
                >
                  I'm ready, start intake
                  <span aria-hidden="true">→</span>
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Right column — live camera preview + device selectors */}
        <section className="lobby-grid__right">
          <div className="lobby-preview">
            {permission === "granted" && (
              <span className="lobby-preview__pill">
                <span className="dot" /> Camera on
              </span>
            )}
            {permission === "granted" ? (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  transform: "scaleX(-1)",
                }}
              />
            ) : (
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 12,
                  padding: 16,
                  textAlign: "center",
                  color: "#020202",
                  fontFamily: "var(--font-family-mono)",
                  fontSize: 13,
                  background: "#D9D9D9",
                }}
              >
                {permission === "pending" ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8, opacity: 0.7 }}>
                    <Spinner size={14} />
                    <span>Requesting camera and microphone…</span>
                  </span>
                ) : (
                  <>
                    <span style={{ maxWidth: 280, lineHeight: 1.4 }}>
                      {permissionError ??
                        "We need camera and microphone access to start the intake."}
                    </span>
                    <button
                      type="button"
                      onClick={retry}
                      className="btn-outline"
                      style={{ padding: "6px 12px", fontSize: 13 }}
                    >
                      Retry
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <span className="lobby-devices-label">Audio &amp; video</span>
          <div className="lobby-pill-list">
            <DevicePill
              label="Camera"
              selectedId={selectedCameraId}
              devices={cameras}
              emptyText="No camera detected"
              disabled={permission !== "granted"}
              onChange={onSelectCamera}
            />
            <DevicePill
              label="Microphone"
              selectedId={selectedMicId}
              devices={mics}
              emptyText="No microphone detected"
              disabled={permission !== "granted"}
              onChange={onSelectMic}
            />
            <DevicePill
              label="Speaker"
              selectedId={selectedSpeakerId}
              devices={speakers}
              emptyText={supportsSetSinkId ? "No speakers detected" : "System default"}
              disabled={!supportsSetSinkId || permission !== "granted"}
              onChange={onSelectSpeaker}
            />
          </div>
        </section>
      </div>
    </div>
  );
}

interface DevicePillProps {
  label: string;
  selectedId: string | null;
  devices: DeviceInfo[];
  emptyText: string;
  disabled?: boolean;
  onChange: (deviceId: string) => void;
}

function DevicePill({
  label,
  selectedId,
  devices,
  emptyText,
  disabled = false,
  onChange,
}: DevicePillProps) {
  const selected = devices.find((d) => d.deviceId === selectedId);
  const displayLabel = selected?.label ?? (devices.length === 0 ? emptyText : "Default");

  return (
    <label className={`lobby-pill${disabled ? " lobby-pill--static" : ""}`}>
      <PixelIcon name={DEVICE_ICON[label] ?? "camera"} className="lobby-pill__icon" />
      <span className="lobby-pill__label">{label}</span>
      <span className="lobby-pill__value" title={displayLabel}>
        <span className="lobby-pill__device-name">{displayLabel}</span>
      </span>
      <PixelIcon name="chevron" className="lobby-pill__chevron" />
      {!disabled && (
        <select
          className="lobby-pill__native"
          value={selectedId ?? ""}
          onChange={(e) => onChange(e.target.value)}
        >
          {devices.length === 0 && <option value="">{emptyText}</option>}
          {devices.map((d) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label}
            </option>
          ))}
        </select>
      )}
    </label>
  );
}
