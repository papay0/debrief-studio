// Records the composite canvas + mixed audio (user mic + Claudio) into
// a single file. Prefers MP4 (Chrome 126+ / Safari 14.1+); falls back to
// webm on older browsers. Downloads directly from the browser on stop.

const MIME_CANDIDATES = [
  "video/mp4;codecs=avc1.4d0028,mp4a.40.2",
  "video/mp4;codecs=avc1,mp4a.40.2",
  "video/mp4;codecs=avc1",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

function pickMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const m of MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return "";
}

function extFor(mime: string): string {
  return mime.startsWith("video/mp4") ? "mp4" : "webm";
}

function timestamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
    `-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  );
}

export type RecorderHandle = {
  stop: () => Promise<{ blob: Blob; mimeType: string; filename: string }>;
  getDurationMs: () => number;
  getMimeType: () => string;
};

export type StartRecorderOpts = {
  /** Canvas to captureStream from. Ignored if videoStream is provided. */
  canvas?: HTMLCanvasElement;
  /** Pre-made video stream (e.g. from getDisplayMedia). Overrides canvas. */
  videoStream?: MediaStream;
  audioStreams: MediaStream[];
  fps?: number;
  videoBitsPerSecond?: number;
  audioBitsPerSecond?: number;
};

export function startRecorder(opts: StartRecorderOpts): RecorderHandle {
  const mimeType = pickMimeType();
  if (!mimeType) {
    throw new Error("No supported MediaRecorder video MIME type in this browser.");
  }

  const fps = opts.fps ?? 30;
  let videoStream: MediaStream;
  if (opts.videoStream) {
    videoStream = opts.videoStream;
  } else if (opts.canvas) {
    videoStream = opts.canvas.captureStream(fps);
  } else {
    throw new Error("recorder requires either canvas or videoStream");
  }

  const audioCtx = new AudioContext();
  const dest = audioCtx.createMediaStreamDestination();
  for (const s of opts.audioStreams) {
    if (s.getAudioTracks().length === 0) continue;
    const src = audioCtx.createMediaStreamSource(s);
    const gain = audioCtx.createGain();
    gain.gain.value = 1.0;
    src.connect(gain);
    gain.connect(dest);
  }

  const combined = new MediaStream();
  videoStream.getVideoTracks().forEach((t) => combined.addTrack(t));
  dest.stream.getAudioTracks().forEach((t) => combined.addTrack(t));

  const recorder = new MediaRecorder(combined, {
    mimeType,
    videoBitsPerSecond: opts.videoBitsPerSecond ?? 8_000_000,
    audioBitsPerSecond: opts.audioBitsPerSecond ?? 192_000,
  });

  const chunks: BlobPart[] = [];
  recorder.addEventListener("dataavailable", (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  });

  const startedAt = performance.now();
  recorder.start(1000);

  async function stop() {
    // If the recorder is already inactive (e.g. the user clicked the
    // browser's "Stop sharing" button during tab capture and MediaRecorder
    // auto-stopped when its video track ended), skip straight to blob
    // finalization instead of throwing.
    if (recorder.state !== "inactive") {
      const finished = new Promise<void>((resolve) => {
        recorder.addEventListener("stop", () => resolve(), { once: true });
      });
      recorder.stop();
      await finished;
    }

    videoStream.getTracks().forEach((t) => t.stop());
    try {
      await audioCtx.close();
    } catch {
      /* */
    }

    const blob = new Blob(chunks, { type: mimeType });
    const ext = extFor(mimeType);
    const filename = `debrief-${timestamp()}.${ext}`;
    return { blob, mimeType, filename };
  }

  return {
    stop,
    getDurationMs: () => performance.now() - startedAt,
    getMimeType: () => mimeType,
  };
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}
