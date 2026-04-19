/// <reference lib="webworker" />
import * as ort from "onnxruntime-web";

const MODEL_URL = "/models/rvm_mobilenetv3_fp32.onnx";
const MATTE_W = 320;
const MATTE_H = 180;
const HW = MATTE_W * MATTE_H;
const DOWNSAMPLE_RATIO = 0.6;

let session: ort.InferenceSession | null = null;
let state = {
  r1: zeroState(),
  r2: zeroState(),
  r3: zeroState(),
  r4: zeroState(),
};
let canvas: OffscreenCanvas | null = null;
let ctx: OffscreenCanvasRenderingContext2D | null = null;
const srcBuf = new Float32Array(3 * HW);

function zeroState(): ort.Tensor {
  return new ort.Tensor("float32", new Float32Array([0]), [1, 1, 1, 1]);
}

async function init(): Promise<void> {
  ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.3/dist/";
  ort.env.wasm.numThreads = Math.max(1, Math.min(4, self.navigator.hardwareConcurrency || 2));
  session = await ort.InferenceSession.create(MODEL_URL, {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  });
  canvas = new OffscreenCanvas(MATTE_W, MATTE_H);
  ctx = canvas.getContext("2d", { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
}

async function infer(bitmap: ImageBitmap): Promise<Uint8ClampedArray> {
  if (!session || !ctx) throw new Error("worker not initialized");
  ctx.drawImage(bitmap, 0, 0, MATTE_W, MATTE_H);
  bitmap.close();
  const pixels = ctx.getImageData(0, 0, MATTE_W, MATTE_H).data;

  for (let i = 0; i < HW; i++) {
    const p = i * 4;
    srcBuf[i] = pixels[p] / 255;
    srcBuf[HW + i] = pixels[p + 1] / 255;
    srcBuf[2 * HW + i] = pixels[p + 2] / 255;
  }

  const src = new ort.Tensor("float32", srcBuf, [1, 3, MATTE_H, MATTE_W]);
  const downsample_ratio = new ort.Tensor(
    "float32",
    new Float32Array([DOWNSAMPLE_RATIO]),
    [1],
  );

  const results = await session.run({
    src,
    r1i: state.r1,
    r2i: state.r2,
    r3i: state.r3,
    r4i: state.r4,
    downsample_ratio,
  });

  state.r1 = results.r1o as ort.Tensor;
  state.r2 = results.r2o as ort.Tensor;
  state.r3 = results.r3o as ort.Tensor;
  state.r4 = results.r4o as ort.Tensor;

  const pha = results.pha.data as Float32Array;
  const alpha = new Uint8ClampedArray(HW * 4);
  for (let i = 0; i < HW; i++) {
    const v = Math.round(pha[i] * 255);
    const p = i * 4;
    alpha[p] = 255;
    alpha[p + 1] = 255;
    alpha[p + 2] = 255;
    alpha[p + 3] = v;
  }
  return alpha;
}

function reset(): void {
  state = {
    r1: zeroState(),
    r2: zeroState(),
    r3: zeroState(),
    r4: zeroState(),
  };
}

type InMsg =
  | { id: number; type: "init" }
  | { id: number; type: "infer"; bitmap: ImageBitmap }
  | { id: number; type: "reset" };

self.addEventListener("message", async (e: MessageEvent<InMsg>) => {
  const msg = e.data;
  try {
    if (msg.type === "init") {
      await init();
      (self as unknown as Worker).postMessage({ id: msg.id, ok: true });
    } else if (msg.type === "infer") {
      const alpha = await infer(msg.bitmap);
      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, alpha },
        { transfer: [alpha.buffer] },
      );
    } else if (msg.type === "reset") {
      reset();
      (self as unknown as Worker).postMessage({ id: msg.id, ok: true });
    }
  } catch (err) {
    (self as unknown as Worker).postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
