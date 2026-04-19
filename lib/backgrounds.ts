export type Background = {
  id: string;
  label: string;
  src: string;
};

export const BACKGROUNDS: Background[] = [
  { id: "office", label: "Modern office", src: "/backgrounds/office.jpg" },
  { id: "library", label: "Library", src: "/backgrounds/library.jpg" },
  { id: "minimal", label: "Minimal white", src: "/backgrounds/minimal.jpg" },
  { id: "cozy", label: "Cozy room", src: "/backgrounds/cozy.jpg" },
  { id: "industrial", label: "Industrial loft", src: "/backgrounds/industrial.jpg" },
];

export function renderBackground(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  w: number,
  h: number,
) {
  if (!img || !img.complete || img.naturalWidth === 0) {
    ctx.fillStyle = "#0a0a0a";
    ctx.fillRect(0, 0, w, h);
    return;
  }

  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const srcAspect = iw / ih;
  const dstAspect = w / h;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  if (srcAspect > dstAspect) {
    sw = ih * dstAspect;
    sx = (iw - sw) / 2;
  } else {
    sh = iw / dstAspect;
    sy = (ih - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);

  const rg = ctx.createRadialGradient(
    w / 2,
    h / 2,
    Math.min(w, h) * 0.4,
    w / 2,
    h / 2,
    Math.max(w, h) * 0.85,
  );
  rg.addColorStop(0, "rgba(0,0,0,0)");
  rg.addColorStop(1, "rgba(0,0,0,0.4)");
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, w, h);
}
