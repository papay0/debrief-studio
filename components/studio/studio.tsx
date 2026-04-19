"use client";

import { useEffect, useRef, useState } from "react";
import {
  createMatter,
  resetMatterState,
  runMatting,
  MATTE_W,
  MATTE_H,
  type Matter,
} from "@/lib/matting";
import { BACKGROUNDS, renderBackground, type Background } from "@/lib/backgrounds";
import { drawAvatar } from "@/lib/avatar";
import {
  drawOffice,
  stationCanvasX,
  STATIONS,
  STATION_IDS,
  type StationId,
} from "@/lib/scene";
import { PERSONA_LIST, PERSONAS, type PersonaId } from "@/lib/personas";
import {
  startRealtimeSession,
  sendImageToClaudio,
  type RealtimeHandle,
} from "@/lib/realtime";
import {
  startRecorder,
  downloadBlob,
  formatDuration,
  type RecorderHandle,
} from "@/lib/recorder";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const W = 1920;
const H = 1080;

const PERSON_RECT = { x: 0, y: 0, w: 1920, h: 1080 };
const AVATAR_Y = 890;
const SAFE_SIDE_HYSTERESIS = 220;
const WANDER_MIN_MS = 7000;
const WANDER_MAX_MS = 14000;
const ARRIVAL_EPSILON = 10;
const RESEARCH_LINGER_MS = 2500;

type SceneState =
  | { kind: "at"; station: StationId; nextWanderAt: number }
  | { kind: "walking"; from: StationId; to: StationId };

const CAMERA_STORAGE_KEY = "debrief-studio.camera-id";
const PERSONA_STORAGE_KEY = "debrief-studio.persona";
const BRIEFING_STORAGE_KEY = "debrief-studio.briefing";

function findPersonBoundsX(
  alpha: ImageData,
  width: number,
  height: number,
): { minX: number; maxX: number } | null {
  const data = alpha.data;
  let minX = width;
  let maxX = -1;
  for (let y = 0; y < height; y += 3) {
    const rowStart = y * width;
    for (let x = 0; x < width; x += 2) {
      const a = data[(rowStart + x) * 4 + 3];
      if (a > 128) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
  }
  return maxX >= 0 ? { minX, maxX } : null;
}

function coverCrop(srcW: number, srcH: number, dstW: number, dstH: number) {
  const srcAspect = srcW / srcH;
  const dstAspect = dstW / dstH;
  if (srcAspect > dstAspect) {
    const sh = srcH;
    const sw = sh * dstAspect;
    return { sx: (srcW - sw) / 2, sy: 0, sw, sh };
  }
  const sw = srcW;
  const sh = sw / dstAspect;
  return { sx: 0, sy: (srcH - sh) / 2, sw, sh };
}

export function Studio() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  const [bg, setBg] = useState<Background>(BACKGROUNDS[0]);
  const bgRef = useRef(bg);
  bgRef.current = bg;

  const [status, setStatus] = useState("Initializing…");
  const [error, setError] = useState<string | null>(null);

  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const [persona, setPersona] = useState<PersonaId>("sassy");
  const [briefing, setBriefing] = useState("");
  const [connectionState, setConnectionState] = useState<
    "idle" | "connecting" | "live" | "error"
  >("idle");
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [shareFlash, setShareFlash] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordDurationMs, setRecordDurationMs] = useState(0);
  const [recordError, setRecordError] = useState<string | null>(null);
  const recorderRef = useRef<RecorderHandle | null>(null);

  const bgImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const matterRef = useRef<Matter | null>(null);

  const realtimeRef = useRef<RealtimeHandle | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const analyserBufRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

  const personBoundsRef = useRef<{ minX: number; maxX: number }>({
    minX: W * 0.3,
    maxX: W * 0.7,
  });
  const orbPosRef = useRef<{ x: number; y: number; vx: number }>({
    x: STATIONS.coffee.avatarX,
    y: AVATAR_Y,
    vx: 0,
  });
  const sceneStateRef = useRef<SceneState>({
    kind: "at",
    station: "coffee",
    nextWanderAt: 0,
  });
  const safeSideRef = useRef<"left" | "right">("right");
  const researchingRef = useRef(false);
  const researchUntilRef = useRef(0);

  useEffect(() => {
    const camId = localStorage.getItem(CAMERA_STORAGE_KEY);
    if (camId) setDeviceId(camId);
    const savedPersona = localStorage.getItem(PERSONA_STORAGE_KEY);
    if (savedPersona && savedPersona in PERSONAS) {
      setPersona(savedPersona as PersonaId);
    }
    const savedBriefing = localStorage.getItem(BRIEFING_STORAGE_KEY);
    if (savedBriefing) setBriefing(savedBriefing);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (deviceId) localStorage.setItem(CAMERA_STORAGE_KEY, deviceId);
  }, [deviceId]);

  useEffect(() => {
    localStorage.setItem(PERSONA_STORAGE_KEY, persona);
  }, [persona]);

  useEffect(() => {
    localStorage.setItem(BRIEFING_STORAGE_KEY, briefing);
  }, [briefing]);

  useEffect(() => {
    let cancelled = false;
    let raf = 0;

    BACKGROUNDS.forEach((b) => {
      if (bgImagesRef.current.has(b.id)) return;
      const img = new Image();
      img.src = b.src;
      bgImagesRef.current.set(b.id, img);
    });

    const personCanvas = document.createElement("canvas");
    personCanvas.width = W;
    personCanvas.height = H;
    const personCtx = personCanvas.getContext("2d")!;

    const alphaCanvas = document.createElement("canvas");
    alphaCanvas.width = MATTE_W;
    alphaCanvas.height = MATTE_H;
    const alphaCtx = alphaCanvas.getContext("2d")!;

    (async () => {
      try {
        setStatus((prev) => (prev === "Running" ? prev : "Loading matting model…"));
        matterRef.current = await createMatter();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setStatus("Error");
      }
    })();

    let inferring = false;
    let mattingBroken = false;
    function loop() {
      if (cancelled) return;
      raf = requestAnimationFrame(loop);

      const video = videoRef.current;
      const canvas = canvasRef.current;
      const matter = matterRef.current;
      if (!video || !canvas || video.readyState < 2) return;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;
      const crop = coverCrop(vw, vh, PERSON_RECT.w, PERSON_RECT.h);

      if (matter && !inferring && !mattingBroken) {
        inferring = true;
        runMatting(matter, video, crop.sx, crop.sy, crop.sw, crop.sh)
          .then(() => {
            alphaCtx.putImageData(matter.alphaImageData, 0, 0);

            const bounds = findPersonBoundsX(
              matter.alphaImageData,
              MATTE_W,
              MATTE_H,
            );
            if (bounds) {
              const scaleX = W / MATTE_W;
              const mirroredMin = W - bounds.maxX * scaleX;
              const mirroredMax = W - bounds.minX * scaleX;
              personBoundsRef.current.minX =
                personBoundsRef.current.minX * 0.82 + mirroredMin * 0.18;
              personBoundsRef.current.maxX =
                personBoundsRef.current.maxX * 0.82 + mirroredMax * 0.18;
            }

            setError((prev) => (prev ? null : prev));
          })
          .catch((e) => {
            mattingBroken = true;
            setError(e instanceof Error ? e.message : String(e));
          })
          .finally(() => {
            inferring = false;
          });
      }

      const bgImg = bgImagesRef.current.get(bgRef.current.id) ?? null;
      renderBackground(ctx, bgImg, W, H);

      const now = performance.now();

      const pb = personBoundsRef.current;
      const leftRoom = Math.max(0, pb.minX);
      const rightRoom = Math.max(0, W - pb.maxX);
      const curSide = safeSideRef.current;
      if (curSide === "right" && leftRoom > rightRoom + SAFE_SIDE_HYSTERESIS) {
        safeSideRef.current = "left";
      } else if (curSide === "left" && rightRoom > leftRoom + SAFE_SIDE_HYSTERESIS) {
        safeSideRef.current = "right";
      }
      const flipped = safeSideRef.current === "left";

      const researching =
        researchingRef.current || now < researchUntilRef.current;

      drawOffice(ctx, {
        flipped,
        researching,
        time: now,
        canvasW: W,
      });

      if (matter?.ready) {
        personCtx.clearRect(0, 0, W, H);
        personCtx.save();
        personCtx.translate(PERSON_RECT.x + PERSON_RECT.w, PERSON_RECT.y);
        personCtx.scale(-1, 1);
        personCtx.drawImage(
          video,
          crop.sx,
          crop.sy,
          crop.sw,
          crop.sh,
          0,
          0,
          PERSON_RECT.w,
          PERSON_RECT.h,
        );
        personCtx.globalCompositeOperation = "destination-in";
        personCtx.drawImage(alphaCanvas, 0, 0, PERSON_RECT.w, PERSON_RECT.h);
        personCtx.globalCompositeOperation = "source-over";
        personCtx.restore();

        ctx.drawImage(personCanvas, 0, 0);
      }

      let amp = 0;
      let talking = false;
      const analyser = analyserRef.current;
      if (analyser) {
        let buf = analyserBufRef.current;
        if (!buf || buf.length !== analyser.frequencyBinCount) {
          buf = new Uint8Array(analyser.frequencyBinCount);
          analyserBufRef.current = buf;
        }
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = (buf[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / buf.length);
        if (rms > 0.02) {
          amp = Math.min(1, rms * 4);
          talking = true;
        }
      }
      if (!talking) {
        const breath = 0.5 + 0.5 * Math.sin(now / 640);
        amp = breath * 0.3;
      }

      const op = orbPosRef.current;
      {
        const s0 = sceneStateRef.current;
        if (researching) {
          const atDesk = s0.kind === "at" && s0.station === "desk";
          const goingToDesk = s0.kind === "walking" && s0.to === "desk";
          if (!atDesk && !goingToDesk) {
            const from = s0.kind === "at" ? s0.station : s0.from;
            sceneStateRef.current = { kind: "walking", from, to: "desk" };
          }
        }
      }
      {
        const s1 = sceneStateRef.current;
        if (s1.kind === "walking") {
          const tx = stationCanvasX(s1.to, flipped, W);
          if (Math.abs(op.x - tx) < ARRIVAL_EPSILON) {
            const wait =
              WANDER_MIN_MS + Math.random() * (WANDER_MAX_MS - WANDER_MIN_MS);
            sceneStateRef.current = {
              kind: "at",
              station: s1.to,
              nextWanderAt: now + wait,
            };
          }
        } else if (!talking && !researching && now >= s1.nextWanderAt) {
          const others = STATION_IDS.filter((s) => s !== s1.station);
          const to = others[Math.floor(Math.random() * others.length)];
          sceneStateRef.current = { kind: "walking", from: s1.station, to };
        }
      }

      const s = sceneStateRef.current;
      const targetStation = s.kind === "walking" ? s.to : s.station;
      const targetX = stationCanvasX(targetStation, flipped, W);
      const targetY = AVATAR_Y;

      const prevX = op.x;
      op.x += (targetX - op.x) * 0.06;
      op.y += (targetY - op.y) * 0.08;
      op.vx = op.x - prevX;

      drawAvatar(ctx, {
        cx: op.x,
        cy: op.y,
        vx: op.vx,
        amp,
        talking,
        time: now,
      });
    }

    raf = requestAnimationFrame(loop);

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      matterRef.current?.release();
      matterRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;
    let stream: MediaStream | null = null;

    async function acquire() {
      try {
        setStatus("Requesting camera…");

        const baseVideo: MediaTrackConstraints = {
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 30 },
        };

        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: deviceId
              ? { ...baseVideo, deviceId: { exact: deviceId } }
              : { ...baseVideo, facingMode: "user" },
            audio: false,
          });
        } catch (e) {
          if (deviceId && e instanceof Error && e.name === "OverconstrainedError") {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { ...baseVideo, facingMode: "user" },
              audio: false,
            });
            setDeviceId(null);
          } else {
            throw e;
          }
        }

        if (cancelled) {
          stream?.getTracks().forEach((t) => t.stop());
          return;
        }

        const video = videoRef.current!;
        const prev = video.srcObject as MediaStream | null;
        video.srcObject = stream;
        await video.play();
        prev?.getTracks().forEach((t) => t.stop());

        if (matterRef.current) {
          void resetMatterState(matterRef.current);
        }

        const devs = await navigator.mediaDevices.enumerateDevices();
        if (cancelled) return;
        const cams = devs.filter((d) => d.kind === "videoinput");
        setCameras(cams);

        const active = stream.getVideoTracks()[0]?.getSettings().deviceId;
        if (active && !deviceId) {
          setDeviceId(active);
        }

        setStatus("Running");
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setStatus("Error");
      }
    }

    acquire();

    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [hydrated, deviceId]);

  useEffect(() => {
    async function refresh() {
      const devs = await navigator.mediaDevices.enumerateDevices();
      setCameras(devs.filter((d) => d.kind === "videoinput"));
    }
    navigator.mediaDevices.addEventListener("devicechange", refresh);
    return () => navigator.mediaDevices.removeEventListener("devicechange", refresh);
  }, []);

  useEffect(() => {
    function cleanup() {
      recorderRef.current?.stop().catch(() => {
        /* */
      });
      recorderRef.current = null;
      realtimeRef.current?.stop();
      realtimeRef.current = null;
      audioCtxRef.current?.close();
      audioCtxRef.current = null;
      analyserRef.current = null;
    }
    const onUnload = (e: BeforeUnloadEvent) => {
      if (recorderRef.current) {
        e.preventDefault();
        e.returnValue = "Recording in progress — your take will be lost.";
      }
      cleanup();
    };
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("pagehide", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("pagehide", onUnload);
      cleanup();
    };
  }, []);

  async function startConversation() {
    if (connectionState === "connecting" || connectionState === "live") return;
    setConnectionState("connecting");
    setConnectionError(null);
    try {
      const handle = await startRealtimeSession({
        persona,
        briefing,
        onToolStart: (name) => {
          if (name === "search_web") {
            researchingRef.current = true;
          }
        },
        onToolEnd: (name) => {
          if (name === "search_web") {
            researchingRef.current = false;
            researchUntilRef.current = performance.now() + RESEARCH_LINGER_MS;
          }
        },
      });
      realtimeRef.current = handle;

      const audioEl = audioRef.current!;
      audioEl.srcObject = handle.remoteStream;
      audioEl.play().catch(() => {
        /* autoplay may fail on some browsers; element is muted-by-default elsewhere */
      });

      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(handle.remoteStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      analyserRef.current = analyser;

      setConnectionState("live");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setConnectionError(msg);
      setConnectionState("error");
      realtimeRef.current?.stop();
      realtimeRef.current = null;
    }
  }

  async function startRecording() {
    const handle = realtimeRef.current;
    const canvas = canvasRef.current;
    if (!handle || !canvas || isRecording) return;
    setRecordError(null);
    try {
      const rec = startRecorder({
        canvas,
        audioStreams: [handle.localStream, handle.remoteStream],
      });
      recorderRef.current = rec;
      setRecordDurationMs(0);
      setIsRecording(true);
    } catch (e) {
      setRecordError(e instanceof Error ? e.message : String(e));
    }
  }

  async function stopRecording() {
    const rec = recorderRef.current;
    if (!rec) return;
    recorderRef.current = null;
    setIsRecording(false);
    try {
      const { blob, filename } = await rec.stop();
      downloadBlob(blob, filename);
    } catch (e) {
      setRecordError(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => {
      const rec = recorderRef.current;
      if (rec) setRecordDurationMs(rec.getDurationMs());
    }, 250);
    return () => window.clearInterval(id);
  }, [isRecording]);

  function shareWithClaudio() {
    const handle = realtimeRef.current;
    const canvas = canvasRef.current;
    if (!handle || !canvas) return;

    const shareCanvas = document.createElement("canvas");
    shareCanvas.width = 960;
    shareCanvas.height = 540;
    const shareCtx = shareCanvas.getContext("2d");
    if (!shareCtx) return;
    shareCtx.drawImage(canvas, 0, 0, 960, 540);
    const dataUrl = shareCanvas.toDataURL("image/jpeg", 0.72);

    const ok = sendImageToClaudio(handle, dataUrl);
    if (ok) {
      setShareFlash(true);
      setTimeout(() => setShareFlash(false), 1200);
    }
  }

  async function endConversation() {
    if (recorderRef.current) {
      await stopRecording();
    }
    realtimeRef.current?.stop();
    realtimeRef.current = null;
    audioCtxRef.current?.close();
    audioCtxRef.current = null;
    analyserRef.current = null;
    if (audioRef.current) audioRef.current.srcObject = null;
    setConnectionState("idle");
  }

  const isLive = connectionState === "live";
  const isConnecting = connectionState === "connecting";

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col">
      <header className="px-6 py-4 border-b border-zinc-900 flex items-center justify-between">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg font-semibold tracking-tight">Debrief Studio</h1>
          <span className="text-xs text-zinc-500">news-desk, but the co-host is AI</span>
        </div>
        <span className="text-xs text-zinc-500">
          {isLive ? "Live" : isConnecting ? "Connecting…" : status}
        </span>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center p-6 gap-5">
        <div className="w-full max-w-6xl aspect-video rounded-xl overflow-hidden border border-zinc-800 bg-black shadow-2xl shadow-black/40">
          <canvas ref={canvasRef} width={W} height={H} className="w-full h-full" />
        </div>

        <video ref={videoRef} playsInline muted className="hidden" />
        <audio ref={audioRef} autoPlay className="hidden" />

        <div className="w-full max-w-6xl flex flex-col gap-2">
          <label className="text-xs text-zinc-400 uppercase tracking-wide">
            Briefing — paste article text, notes, or context for this segment
          </label>
          <Textarea
            value={briefing}
            onChange={(e) => setBriefing(e.target.value)}
            placeholder="e.g. OpenAI just announced… / Paste article body here. Claudio will read this before the conversation starts."
            rows={4}
            disabled={isLive || isConnecting}
            className="font-mono text-xs bg-zinc-900/60 border-zinc-800 resize-y"
          />
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
          <div className="flex items-center gap-3">
            <label className="text-sm text-zinc-400">Camera</label>
            <Select
              value={deviceId ?? ""}
              onValueChange={(id) => setDeviceId(id || null)}
              disabled={cameras.length === 0}
            >
              <SelectTrigger className="w-64">
                <SelectValue placeholder="Default camera" />
              </SelectTrigger>
              <SelectContent>
                {cameras.map((c, i) => (
                  <SelectItem key={c.deviceId || `cam-${i}`} value={c.deviceId}>
                    {c.label || `Camera ${i + 1}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-3">
            <label className="text-sm text-zinc-400">Background</label>
            <Select
              value={bg.id}
              onValueChange={(id) => {
                const next = BACKGROUNDS.find((b) => b.id === id);
                if (next) setBg(next);
              }}
            >
              <SelectTrigger className="w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BACKGROUNDS.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-3">
            <label className="text-sm text-zinc-400">Persona</label>
            <Select
              value={persona}
              onValueChange={(id) => setPersona(id as PersonaId)}
              disabled={isLive || isConnecting}
            >
              <SelectTrigger className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PERSONA_LIST.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {isLive ? (
            <>
              <Button
                onClick={shareWithClaudio}
                variant="secondary"
                className={shareFlash ? "bg-sky-500 text-white" : ""}
              >
                {shareFlash ? "Shared ✓" : "Show Claudio"}
              </Button>
              {isRecording ? (
                <Button
                  onClick={stopRecording}
                  variant="secondary"
                  className="bg-red-500 text-white hover:bg-red-600"
                >
                  <span className="inline-block w-2 h-2 rounded-full bg-white mr-2 animate-pulse" />
                  Stop & Save · {formatDuration(recordDurationMs)}
                </Button>
              ) : (
                <Button onClick={startRecording} variant="secondary">
                  ● Record
                </Button>
              )}
              <Button onClick={endConversation} variant="destructive">
                End conversation
              </Button>
            </>
          ) : (
            <Button onClick={startConversation} disabled={isConnecting}>
              {isConnecting ? "Connecting…" : "Talk to Claudio"}
            </Button>
          )}
        </div>

        {error && (
          <div className="text-red-400 text-sm font-mono max-w-lg text-center">
            {error}
          </div>
        )}
        {connectionError && (
          <div className="text-red-400 text-sm font-mono max-w-lg text-center">
            {connectionError}
          </div>
        )}
        {recordError && (
          <div className="text-red-400 text-sm font-mono max-w-lg text-center">
            Recording error: {recordError}
          </div>
        )}
      </main>
    </div>
  );
}
