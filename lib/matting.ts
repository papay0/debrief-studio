// Thin main-thread client around the ONNX matting worker. Keeps the same
// public shape the Studio code already uses.

export const MATTE_W = 320;
export const MATTE_H = 180;

type Resolver = (res: { alpha?: Uint8ClampedArray }) => void;
type Rejecter = (err: Error) => void;

class MattingClient {
  private worker: Worker;
  private seq = 0;
  private resolvers = new Map<number, Resolver>();
  private rejecters = new Map<number, Rejecter>();

  constructor(worker: Worker) {
    this.worker = worker;
    worker.addEventListener("message", (e: MessageEvent) => {
      const { id, ok, alpha, error } = e.data ?? {};
      if (typeof id !== "number") return;
      const resolve = this.resolvers.get(id);
      const reject = this.rejecters.get(id);
      this.resolvers.delete(id);
      this.rejecters.delete(id);
      if (ok) resolve?.({ alpha });
      else reject?.(new Error(error ?? "worker error"));
    });
    worker.addEventListener("error", (e) => {
      const err = new Error(e.message || "worker error");
      this.rejecters.forEach((r) => r(err));
      this.resolvers.clear();
      this.rejecters.clear();
    });
  }

  request(
    msg: Record<string, unknown>,
    transfer: Transferable[] = [],
  ): Promise<{ alpha?: Uint8ClampedArray }> {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.resolvers.set(id, resolve);
      this.rejecters.set(id, reject);
      this.worker.postMessage({ id, ...msg }, transfer);
    });
  }

  terminate(): void {
    this.worker.terminate();
    this.resolvers.clear();
    this.rejecters.clear();
  }
}

export type Matter = {
  alphaImageData: ImageData;
  ready: boolean;
  release: () => void;
  client: MattingClient;
};

export async function createMatter(): Promise<Matter> {
  const worker = new Worker(new URL("./matting.worker.ts", import.meta.url), {
    type: "module",
  });
  const client = new MattingClient(worker);
  await client.request({ type: "init" });
  return {
    alphaImageData: new ImageData(MATTE_W, MATTE_H),
    ready: false,
    release: () => client.terminate(),
    client,
  };
}

export async function resetMatterState(m: Matter): Promise<void> {
  await m.client.request({ type: "reset" });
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
  const bitmap = await createImageBitmap(
    video,
    cropSx,
    cropSy,
    cropSw,
    cropSh,
    {
      resizeWidth: MATTE_W,
      resizeHeight: MATTE_H,
      resizeQuality: "medium",
    },
  );
  const { alpha } = await m.client.request(
    { type: "infer", bitmap },
    [bitmap],
  );
  if (alpha) {
    m.alphaImageData.data.set(alpha);
    m.ready = true;
  }
}
