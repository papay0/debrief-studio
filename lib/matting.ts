import * as ort from "onnxruntime-web";

const MODEL_URL = "/models/rvm_mobilenetv3_fp32.onnx";

export const MATTE_W = 320;
export const MATTE_H = 180;

const DOWNSAMPLE_RATIO = 0.6;

let wasmConfigured = false;
function configureOrt() {
  if (wasmConfigured) return;
  ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.3/dist/";
  ort.env.wasm.numThreads = Math.max(1, Math.min(4, navigator.hardwareConcurrency || 2));
  wasmConfigured = true;
}

export type Matter = {
  session: ort.InferenceSession;
  state: {
    r1: ort.Tensor;
    r2: ort.Tensor;
    r3: ort.Tensor;
    r4: ort.Tensor;
  };
  inCanvas: OffscreenCanvas;
  inCtx: OffscreenCanvasRenderingContext2D;
  alphaImageData: ImageData;
  ready: boolean;
};

function zeroState(): ort.Tensor {
  return new ort.Tensor("float32", new Float32Array([0]), [1, 1, 1, 1]);
}

export async function createMatter(): Promise<Matter> {
  configureOrt();

  const session = await ort.InferenceSession.create(MODEL_URL, {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  });

  const inCanvas = new OffscreenCanvas(MATTE_W, MATTE_H);
  const inCtx = inCanvas.getContext("2d", {
    willReadFrequently: true,
  }) as OffscreenCanvasRenderingContext2D;

  return {
    session,
    state: { r1: zeroState(), r2: zeroState(), r3: zeroState(), r4: zeroState() },
    inCanvas,
    inCtx,
    alphaImageData: new ImageData(MATTE_W, MATTE_H),
    ready: false,
  };
}

export function resetMatterState(m: Matter) {
  m.state.r1 = zeroState();
  m.state.r2 = zeroState();
  m.state.r3 = zeroState();
  m.state.r4 = zeroState();
  m.ready = false;
}

export async function runMatting(
  m: Matter,
  video: HTMLVideoElement,
  cropSx: number,
  cropSy: number,
  cropSw: number,
  cropSh: number,
): Promise<void> {
  const W = MATTE_W;
  const H = MATTE_H;
  const HW = W * H;

  m.inCtx.drawImage(video, cropSx, cropSy, cropSw, cropSh, 0, 0, W, H);
  const imageData = m.inCtx.getImageData(0, 0, W, H);

  const srcData = new Float32Array(3 * HW);
  const pixels = imageData.data;
  for (let i = 0; i < HW; i++) {
    const p = i * 4;
    srcData[i] = pixels[p] / 255;
    srcData[HW + i] = pixels[p + 1] / 255;
    srcData[2 * HW + i] = pixels[p + 2] / 255;
  }

  const src = new ort.Tensor("float32", srcData, [1, 3, H, W]);
  const downsample_ratio = new ort.Tensor(
    "float32",
    new Float32Array([DOWNSAMPLE_RATIO]),
    [1],
  );

  const results = await m.session.run({
    src,
    r1i: m.state.r1,
    r2i: m.state.r2,
    r3i: m.state.r3,
    r4i: m.state.r4,
    downsample_ratio,
  });

  m.state.r1 = results.r1o as ort.Tensor;
  m.state.r2 = results.r2o as ort.Tensor;
  m.state.r3 = results.r3o as ort.Tensor;
  m.state.r4 = results.r4o as ort.Tensor;

  const pha = results.pha.data as Float32Array;
  const alpha = m.alphaImageData.data;
  for (let i = 0; i < HW; i++) {
    const v = Math.round(pha[i] * 255);
    const p = i * 4;
    alpha[p] = 255;
    alpha[p + 1] = 255;
    alpha[p + 2] = 255;
    alpha[p + 3] = v;
  }
  m.ready = true;
}
