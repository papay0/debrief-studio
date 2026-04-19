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
import { drawOrb } from "@/lib/orb";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const W = 1920;
const H = 1080;

const PERSON_RECT = { x: 0, y: 0, w: 1920, h: 1080 };
const ORB = { cx: 1580, cy: 520, r: 210 };

const CAMERA_STORAGE_KEY = "debrief-studio.camera-id";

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

  const [bg, setBg] = useState<Background>(BACKGROUNDS[0]);
  const bgRef = useRef(bg);
  bgRef.current = bg;

  const [status, setStatus] = useState("Initializing…");
  const [error, setError] = useState<string | null>(null);

  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const bgImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const matterRef = useRef<Matter | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem(CAMERA_STORAGE_KEY);
    if (saved) setDeviceId(saved);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (deviceId) localStorage.setItem(CAMERA_STORAGE_KEY, deviceId);
  }, [deviceId]);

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

      const now = performance.now();
      const breath = 0.5 + 0.5 * Math.sin(now / 640);
      drawOrb(ctx, {
        cx: ORB.cx,
        cy: ORB.cy,
        baseRadius: ORB.r,
        amp: breath * 0.4,
        talking: false,
      });
    }

    raf = requestAnimationFrame(loop);

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      matterRef.current?.session.release?.();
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

        if (matterRef.current) resetMatterState(matterRef.current);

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

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col">
      <header className="px-6 py-4 border-b border-zinc-900 flex items-center justify-between">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg font-semibold tracking-tight">Debrief Studio</h1>
          <span className="text-xs text-zinc-500">news-desk, but the co-host is AI</span>
        </div>
        <span className="text-xs text-zinc-500">{status}</span>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center p-6 gap-5">
        <div className="w-full max-w-6xl aspect-video rounded-xl overflow-hidden border border-zinc-800 bg-black shadow-2xl shadow-black/40">
          <canvas ref={canvasRef} width={W} height={H} className="w-full h-full" />
        </div>

        <video ref={videoRef} playsInline muted className="hidden" />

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
              <SelectTrigger className="w-56">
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
        </div>

        {error && (
          <div className="text-red-400 text-sm font-mono max-w-lg text-center">
            {error}
          </div>
        )}
      </main>
    </div>
  );
}
