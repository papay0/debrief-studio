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
  drawChrome,
  computeContentLayout,
  drawContentPanel,
  drawCameraPanel,
} from "@/lib/chrome";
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
const AVATAR_Y = 893; // feet line up with the top of the lower-third bar
const SAFE_SIDE_HYSTERESIS = 220;
const WANDER_MIN_MS = 7000;
const WANDER_MAX_MS = 14000;
const ARRIVAL_EPSILON = 10;
const RESEARCH_LINGER_MS = 2500;
const SHOW_NAME = "DEBRIEF";
const SOURCE_CARD_MS = 6500;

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
  const connectionStateRef = useRef<"idle" | "connecting" | "live" | "error">(
    "idle",
  );
  connectionStateRef.current = connectionState;
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [shareFlash, setShareFlash] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordDurationMs, setRecordDurationMs] = useState(0);
  const [recordError, setRecordError] = useState<string | null>(null);
  const recorderRef = useRef<RecorderHandle | null>(null);
  const offlineMicRef = useRef<MediaStream | null>(null);

  type ContentKind = "none" | "image" | "iframe";
  const [contentKind, setContentKind] = useState<ContentKind>("none");
  const contentKindRef = useRef<ContentKind>("none");
  contentKindRef.current = contentKind;
  const contentImageRef = useRef<HTMLImageElement | null>(null);
  const contentFileInputRef = useRef<HTMLInputElement>(null);
  const contentScrollRef = useRef(0);
  const contentMaxScrollRef = useRef(0);
  const [urlInput, setUrlInput] = useState("");
  const [iframeUrl, setIframeUrl] = useState("");
  const iframeSnapshotRef = useRef<HTMLImageElement | null>(null);
  const [iframeBox, setIframeBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const lastSearchRef = useRef<{ title: string; domain: string; at: number } | null>(
    null,
  );
  const briefingRef = useRef("");
  briefingRef.current = briefing;
  const personaRef = useRef<PersonaId>("sassy");
  personaRef.current = persona;
  const isRecordingRef = useRef(false);
  isRecordingRef.current = isRecording;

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

    const sceneCanvas = document.createElement("canvas");
    sceneCanvas.width = W;
    sceneCanvas.height = H;
    const sceneCtx = sceneCanvas.getContext("2d")!;

    // Second offscreen canvas for Claudio's PIP (scene without the person).
    const claudioCanvas = document.createElement("canvas");
    claudioCanvas.width = W;
    claudioCanvas.height = H;
    const claudioCtx = claudioCanvas.getContext("2d")!;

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
      renderBackground(sceneCtx, bgImg, W, H);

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

        sceneCtx.drawImage(personCanvas, 0, 0);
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

      // Render a Claudio close-up for the right PIP. Solid bg with a
      // subtle blue glow, then the avatar drawn large and centered —
      // he's a co-host in a PIP, not a tiny figure in a scene.
      claudioCtx.fillStyle = "#0a1424";
      claudioCtx.fillRect(0, 0, W, H);
      const pipG = claudioCtx.createRadialGradient(
        W / 2,
        H / 2,
        0,
        W / 2,
        H / 2,
        W / 2,
      );
      pipG.addColorStop(0, "rgba(46, 124, 246, 0.35)");
      pipG.addColorStop(1, "rgba(46, 124, 246, 0)");
      claudioCtx.fillStyle = pipG;
      claudioCtx.fillRect(0, 0, W, H);
      claudioCtx.save();
      claudioCtx.translate(W / 2, H / 2 + 60);
      claudioCtx.scale(6, 6);
      drawAvatar(claudioCtx, {
        cx: 0,
        cy: 0,
        vx: 0,
        amp,
        talking,
        time: now,
      });
      claudioCtx.restore();

      // Final composite to the visible canvas.
      const ck = contentKindRef.current;
      if (ck === "image" && contentImageRef.current) {
        const layout = computeContentLayout({ W, H });
        ctx.fillStyle = "#0a0a0a";
        ctx.fillRect(0, 0, W, H);
        const { maxScroll } = drawContentPanel(
          ctx,
          contentImageRef.current,
          layout.content,
          contentScrollRef.current,
        );
        contentMaxScrollRef.current = maxScroll;
        if (contentScrollRef.current > maxScroll) {
          contentScrollRef.current = maxScroll;
        }
        drawCameraPanel(ctx, sceneCanvas, layout.cameraHost, W, H);
        drawCameraPanel(ctx, claudioCanvas, layout.cameraGuest, W, H);
      } else if (ck === "iframe") {
        const layout = computeContentLayout({ W, H });
        ctx.fillStyle = "#0a0a0a";
        ctx.fillRect(0, 0, W, H);
        // Behind the real DOM iframe, draw whatever snapshot we have
        // for this URL so the canvas bitmap (what plain Record
        // captures) still has article content instead of a blank slot.
        drawContentPanel(
          ctx,
          iframeSnapshotRef.current,
          layout.content,
          0,
        );
        drawCameraPanel(ctx, sceneCanvas, layout.cameraHost, W, H);
        drawCameraPanel(ctx, claudioCanvas, layout.cameraGuest, W, H);
      } else {
        ctx.drawImage(sceneCanvas, 0, 0);
      }

      const briefingText = briefingRef.current;
      const briefingLines = briefingText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const cs = connectionStateRef.current;
      const stateFallback =
        cs === "live"
          ? "LIVE ON DEBRIEF"
          : cs === "connecting"
            ? "CONNECTING…"
            : "READY TO ROLL";
      const segmentTitle = briefingLines[0] || stateFallback;
      const topics = briefingLines.slice(1, 5);

      const search = lastSearchRef.current;
      const lastSearch =
        search && now - search.at < SOURCE_CARD_MS ? search : null;

      const personaDef = PERSONAS[personaRef.current];

      drawChrome(
        ctx,
        {
          time: now,
          now: new Date(),
          personaLabel: personaDef.label,
          personaHandle: "@CLAUDIO",
          segmentTitle,
          topics,
          recording: isRecordingRef.current,
          recordElapsedMs: recorderRef.current?.getDurationMs() ?? 0,
          lastSearch,
          showName: SHOW_NAME,
        },
        W,
        H,
      );

      // Office + avatar draw ON TOP of chrome so they visually sit on
      // the lower-third bar like a ledge. Suppressed in content mode —
      // that layout uses a smaller camera PIP, no diorama.
      if (contentKindRef.current === "none") {
        drawOffice(ctx, {
          flipped,
          researching,
          time: now,
          canvasW: W,
        });
        drawAvatar(ctx, {
          cx: op.x,
          cy: op.y,
          vx: op.vx,
          amp,
          talking,
          time: now,
        });
      }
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
      offlineMicRef.current?.getTracks().forEach((t) => t.stop());
      offlineMicRef.current = null;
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
        onSearchResult: (preview) => {
          lastSearchRef.current = {
            title: preview.title,
            domain: preview.domain,
            at: performance.now(),
          };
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
    if (isRecording) return;
    setRecordError(null);
    if (contentKindRef.current === "iframe") {
      await startTabRecording();
    } else {
      await startCanvasRecording();
    }
  }

  async function startCanvasRecording() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const streams: MediaStream[] = [];
      const handle = realtimeRef.current;
      if (handle) {
        streams.push(handle.localStream, handle.remoteStream);
      } else {
        const mic = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: false,
        });
        offlineMicRef.current = mic;
        streams.push(mic);
      }
      const rec = startRecorder({ canvas, audioStreams: streams });
      recorderRef.current = rec;
      setRecordDurationMs(0);
      setIsRecording(true);
    } catch (e) {
      setRecordError(e instanceof Error ? e.message : String(e));
      offlineMicRef.current?.getTracks().forEach((t) => t.stop());
      offlineMicRef.current = null;
    }
  }

  async function startTabRecording() {
    if (typeof navigator.mediaDevices.getDisplayMedia !== "function") {
      setRecordError(
        "Tab recording not supported in this browser. Use Chrome or Edge.",
      );
      return;
    }
    try {
      // preferCurrentTab lets the user share THIS tab — without it,
      // Chrome excludes the initiating tab from the picker as a
      // privacy measure (users would see an empty tab list). Tab
      // capture via self-capture does composite cross-origin iframes
      // into the stream, contrary to my earlier hypothesis.
      const display = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30 },
        audio: true,
        // @ts-expect-error vendor option
        preferCurrentTab: true,
      });

      // Audio: mic + tab audio (Claudio plays through the tab's <audio>
      // element so he's already in tab audio — don't mix remoteStream
      // separately or he doubles).
      const streams: MediaStream[] = [];
      const handle = realtimeRef.current;
      if (handle) {
        streams.push(handle.localStream);
      } else {
        const mic = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: false,
        });
        offlineMicRef.current = mic;
        streams.push(mic);
      }
      const tabAudioTracks = display.getAudioTracks();
      if (tabAudioTracks.length > 0) {
        streams.push(new MediaStream(tabAudioTracks));
      }

      const rec = startRecorder({ videoStream: display, audioStreams: streams });

      // Browser's built-in "Stop sharing" button ends the track.
      display.getVideoTracks()[0].addEventListener("ended", () => {
        if (recorderRef.current === rec) void stopRecording();
      });

      recorderRef.current = rec;
      setRecordDurationMs(0);
      setIsRecording(true);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // User cancelled the share picker — silent.
      if (
        !/denied|cancel|aborted/i.test(msg) &&
        !msg.toLowerCase().includes("not allowed")
      ) {
        setRecordError(msg);
      }
      offlineMicRef.current?.getTracks().forEach((t) => t.stop());
      offlineMicRef.current = null;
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
    } finally {
      offlineMicRef.current?.getTracks().forEach((t) => t.stop());
      offlineMicRef.current = null;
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

  function loadContentImage(blob: Blob) {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      contentImageRef.current = img;
      contentScrollRef.current = 0;
      setContentKind("image");
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setRecordError("Failed to load content image.");
    };
    img.src = url;
  }

  function onContentFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    loadContentImage(file);
    e.target.value = "";
  }

  function loadIframe(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const url = /^https?:\/\//i.test(trimmed) ? trimmed : "https://" + trimmed;
    setIframeUrl(url);
    setContentKind("iframe");
    setRecordError(null);
    iframeSnapshotRef.current = null;
    fetchSnapshotForCanvas(url);
  }

  // mShots returns a WordPress "generating" placeholder on the first
  // hit for fresh URLs. Poll with cache-busting until the real image
  // lands, then stop.
  function fetchSnapshotForCanvas(url: string) {
    const attempts = [0, 4000, 10000, 20000, 35000];
    let cancelled = false;
    attempts.forEach((delay, i) => {
      setTimeout(() => {
        if (cancelled) return;
        // If user changed URL in the meantime, stop.
        if (iframeUrl && iframeUrl !== url) return;
        const img = new Image();
        img.onload = () => {
          // Heuristic: mShots placeholder is usually tiny or near-
          // square. Real captures are wide (1600 wide). If we got a
          // decent-sized wide image, lock it in and skip later polls.
          const isWide = img.naturalWidth >= 1200;
          iframeSnapshotRef.current = img;
          if (isWide) cancelled = true;
        };
        img.onerror = () => {
          /* try next */
        };
        img.src = `/api/screenshot?url=${encodeURIComponent(url)}&_t=${i}`;
      }, delay);
    });
  }

  function loadSnapshot(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const url = /^https?:\/\//i.test(trimmed) ? trimmed : "https://" + trimmed;
    setRecordError(null);
    const img = new Image();
    img.onload = () => {
      contentImageRef.current = img;
      contentScrollRef.current = 0;
      setContentKind("image");
    };
    img.onerror = () => {
      setRecordError("Snapshot failed. Site may be blocking screenshots.");
    };
    img.src = `/api/screenshot?url=${encodeURIComponent(url)}`;
  }

  function clearContent() {
    contentImageRef.current = null;
    iframeSnapshotRef.current = null;
    setIframeUrl("");
    setContentKind("none");
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    function update() {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0) return;
      const scale = rect.width / W;
      const panel = computeContentLayout({ W, H }).content;
      setIframeBox({
        left: rect.left + panel.x * scale,
        top: rect.top + panel.y * scale,
        width: panel.w * scale,
        height: panel.h * scale,
      });
    }
    update();
    const observer = new ResizeObserver(update);
    observer.observe(canvas);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    function onWheel(e: WheelEvent) {
      if (contentKindRef.current !== "image") return;
      e.preventDefault();
      contentScrollRef.current = Math.max(
        0,
        Math.min(
          contentMaxScrollRef.current,
          contentScrollRef.current + e.deltaY,
        ),
      );
    }
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const it of items) {
        if (it.type.startsWith("image/")) {
          const f = it.getAsFile();
          if (f) {
            loadContentImage(f);
            e.preventDefault();
            return;
          }
        }
      }
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  async function shareWithClaudio() {
    const handle = realtimeRef.current;
    const canvas = canvasRef.current;
    if (!handle || !canvas) return;

    const shareCanvas = document.createElement("canvas");
    shareCanvas.width = 960;
    shareCanvas.height = 540;
    const shareCtx = shareCanvas.getContext("2d");
    if (!shareCtx) return;
    shareCtx.drawImage(canvas, 0, 0, 960, 540);

    // Iframe content is a DOM element over the canvas, so the canvas
    // has a blank placeholder in its content slot. Composite a real
    // screenshot of the iframe's URL into that slot so Claudio sees
    // the article, not the placeholder.
    if (contentKindRef.current === "iframe" && iframeUrl) {
      try {
        const img = await loadImageFromUrl(
          `/api/screenshot?url=${encodeURIComponent(iframeUrl)}`,
        );
        const layout = computeContentLayout({ W, H });
        const s = 960 / W;
        const panelX = layout.content.x * s;
        const panelY = layout.content.y * s;
        const panelW = layout.content.w * s;
        const panelH = layout.content.h * s;
        const fit = panelW / img.naturalWidth;
        const renderedH = img.naturalHeight * fit;
        shareCtx.save();
        shareCtx.beginPath();
        shareCtx.rect(panelX, panelY, panelW, panelH);
        shareCtx.clip();
        shareCtx.fillStyle = "#f5f5f5";
        shareCtx.fillRect(panelX, panelY, panelW, panelH);
        shareCtx.drawImage(img, panelX, panelY, panelW, renderedH);
        shareCtx.restore();
      } catch (err) {
        console.warn("[share] iframe snapshot failed, sending canvas only", err);
      }
    }

    const dataUrl = shareCanvas.toDataURL("image/jpeg", 0.72);
    const ok = sendImageToClaudio(handle, dataUrl);
    if (ok) {
      setShareFlash(true);
      setTimeout(() => setShareFlash(false), 1200);
    }
  }

  function loadImageFromUrl(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("image load failed"));
      img.src = src;
    });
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
    <div className="h-screen bg-zinc-950 text-zinc-100 flex overflow-hidden">
      <main className="flex-1 flex items-center justify-center p-4 min-w-0 min-h-0">
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          className="max-w-full max-h-full w-auto h-auto rounded-xl border border-zinc-800 bg-black shadow-2xl shadow-black/40 block"
          style={{ aspectRatio: `${W} / ${H}` }}
        />
        <video ref={videoRef} playsInline muted className="hidden" />
        <audio ref={audioRef} autoPlay className="hidden" />
      </main>

      {contentKind === "iframe" && iframeUrl && iframeBox && (
        <iframe
          src={iframeUrl}
          style={{
            position: "fixed",
            left: iframeBox.left,
            top: iframeBox.top,
            width: iframeBox.width,
            height: iframeBox.height,
            border: "3px solid #2e7cf6",
            borderRadius: 4,
            background: "#f5f5f5",
            zIndex: 20,
          }}
          allow="fullscreen; autoplay; encrypted-media; clipboard-read; clipboard-write"
          referrerPolicy="no-referrer"
        />
      )}

      <aside className="w-[380px] shrink-0 border-l border-zinc-900 flex flex-col h-full overflow-y-auto">
        <div className="px-5 py-4 border-b border-zinc-900 flex items-baseline justify-between">
          <div className="flex items-baseline gap-2">
            <h1 className="text-base font-semibold tracking-tight">Debrief Studio</h1>
          </div>
          <span className="text-xs text-zinc-500">
            {isLive ? "Live" : isConnecting ? "Connecting…" : status}
          </span>
        </div>

        <div className="px-5 py-4 flex flex-col gap-4 flex-1">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs text-zinc-400 uppercase tracking-wide">Camera</label>
            <Select
              value={deviceId ?? ""}
              onValueChange={(id) => setDeviceId(id || null)}
              disabled={cameras.length === 0}
            >
              <SelectTrigger className="w-full">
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

          <div className="flex flex-col gap-1.5">
            <label className="text-xs text-zinc-400 uppercase tracking-wide">Background</label>
            <Select
              value={bg.id}
              onValueChange={(id) => {
                const next = BACKGROUNDS.find((b) => b.id === id);
                if (next) setBg(next);
              }}
            >
              <SelectTrigger className="w-full">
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

          <div className="flex flex-col gap-1.5">
            <label className="text-xs text-zinc-400 uppercase tracking-wide">Persona</label>
            <Select
              value={persona}
              onValueChange={(id) => setPersona(id as PersonaId)}
              disabled={isLive || isConnecting}
            >
              <SelectTrigger className="w-full">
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

          <div className="flex flex-col gap-1.5">
            <label className="text-xs text-zinc-400 uppercase tracking-wide">
              Briefing
            </label>
            <Textarea
              value={briefing}
              onChange={(e) => setBriefing(e.target.value)}
              placeholder="Line 1 → segment title. Rest → topic chips. Paste article text so Claudio reads it first."
              rows={6}
              disabled={isLive || isConnecting}
              className="font-mono text-xs bg-zinc-900/60 border-zinc-800 resize-y"
            />
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-xs text-zinc-400 uppercase tracking-wide">Content</label>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadIframe(urlInput);
              }}
              className="flex gap-2"
            >
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="Paste a URL"
                className="flex-1 min-w-0 rounded-md border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-sky-500"
              />
              <Button type="submit" variant="secondary" disabled={!urlInput.trim()}>
                Live
              </Button>
            </form>
            <div className="flex gap-2">
              <Button
                onClick={() => loadSnapshot(urlInput)}
                variant="secondary"
                className="flex-1"
                disabled={!urlInput.trim()}
              >
                📸 Snapshot
              </Button>
              <Button
                onClick={() => contentFileInputRef.current?.click()}
                variant="secondary"
                className="flex-1"
              >
                📎 Image
              </Button>
            </div>
            {contentKind !== "none" && (
              <Button onClick={clearContent} variant="secondary" className="w-full">
                ✕ Hide Content
              </Button>
            )}
            <input
              ref={contentFileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={onContentFileChange}
            />
            <p className="text-xs text-zinc-500 leading-relaxed">
              <b>Live</b> mounts an iframe (some sites block via X-Frame-
              Options — for those use <b>Snapshot</b>). <b>Record Tab</b>{" "}
              opens Chrome&apos;s share picker with this tab preselected;
              enable <b>Share tab audio</b> and click Share. Tab capture
              records iframe content too.
            </p>
          </div>

          <div className="flex flex-col gap-2 pt-2 border-t border-zinc-900">
            {isRecording ? (
              <Button
                onClick={stopRecording}
                variant="secondary"
                className="bg-red-500 text-white hover:bg-red-600 w-full"
              >
                <span className="inline-block w-2 h-2 rounded-full bg-white mr-2 animate-pulse" />
                Stop &amp; Save · {formatDuration(recordDurationMs)}
              </Button>
            ) : (
              <Button onClick={startRecording} variant="secondary" className="w-full">
                ● {contentKind === "iframe" ? "Record Tab" : "Record"}
              </Button>
            )}
          {isLive ? (
            <>
              <Button
                onClick={shareWithClaudio}
                variant="secondary"
                className={shareFlash ? "bg-sky-500 text-white" : ""}
              >
                {shareFlash ? "Shared ✓" : "Show Claudio"}
              </Button>
              <Button onClick={endConversation} variant="destructive">
                End conversation
              </Button>
            </>
          ) : (
            <Button onClick={startConversation} disabled={isConnecting} className="w-full">
              {isConnecting ? "Connecting…" : "Talk to Claudio"}
            </Button>
          )}
          </div>

          {error && (
            <div className="text-red-400 text-xs font-mono">{error}</div>
          )}
          {connectionError && (
            <div className="text-red-400 text-xs font-mono">{connectionError}</div>
          )}
          {recordError && (
            <div className="text-red-400 text-xs font-mono">
              Recording error: {recordError}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
