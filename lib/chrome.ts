// Broadcast-style overlay: scanlines, timestamp, logo, lower-third,
// topic chip, source card, scrolling ticker. Drawn last on top of the
// composite so the recording captures it.

const BRAND_BLUE = "#2e7cf6";
const BRAND_BLUE_GLOW = "rgba(46, 124, 246, 0.18)";
const REC_RED = "#ef4444";
const BAR_BG = "rgba(10, 10, 10, 0.88)";
const BAR_BG_SOLID = "#0a0a0a";
const TEXT_WHITE = "#f5f5f5";
const TEXT_DIM = "#c8c8c8";

export type ChromeState = {
  time: number;
  now: Date;
  personaLabel: string;
  personaHandle: string;
  segmentTitle: string;
  topics: string[];
  recording: boolean;
  recordElapsedMs: number;
  lastSearch: { title: string; domain: string; at: number } | null;
  showName: string;
};

const LOWER_THIRD_H = 100;
const BOTTOM_PADDING = 15;

export const CHROME_BAR_TOP_Y = 1080 - LOWER_THIRD_H - BOTTOM_PADDING;

let scanlinePattern: CanvasPattern | null = null;

function ensureScanlinePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (scanlinePattern) return scanlinePattern;
  const off = document.createElement("canvas");
  off.width = 2;
  off.height = 4;
  const c = off.getContext("2d");
  if (!c) return null;
  c.fillStyle = "rgba(0,0,0,0.18)";
  c.fillRect(0, 0, 2, 1);
  scanlinePattern = ctx.createPattern(off, "repeat");
  return scanlinePattern;
}

function formatClockParts(d: Date): { time: string; date: string } {
  const h24 = d.getHours();
  const ap = h24 >= 12 ? "PM" : "AM";
  const h = h24 % 12 || 12;
  const mm = String(d.getMinutes()).padStart(2, "0");
  const tzParts = d.toLocaleTimeString("en-US", { timeZoneName: "short" }).split(" ");
  const tz = tzParts[tzParts.length - 1] || "";
  const day = d.getDate();
  const mon = d.toLocaleString("en-US", { month: "short" }).toUpperCase();
  return { time: `${h}:${mm} ${ap} ${tz}`, date: `${day} ${mon}` };
}

function formatElapsed(ms: number): string {
  const s = Math.floor(ms / 1000);
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

function drawScanlines(ctx: CanvasRenderingContext2D, W: number, H: number) {
  const p = ensureScanlinePattern(ctx);
  if (!p) return;
  ctx.save();
  ctx.fillStyle = p;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

function drawVignette(ctx: CanvasRenderingContext2D, W: number, H: number) {
  const cx = W / 2;
  const cy = H / 2;
  const r = Math.hypot(cx, cy);
  const g = ctx.createRadialGradient(cx, cy, r * 0.55, cx, cy, r);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, "rgba(5, 15, 40, 0.55)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Faint blue edge glow
  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.strokeStyle = BRAND_BLUE;
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, W - 6, H - 6);
  ctx.restore();
}

function drawTopLeftClock(ctx: CanvasRenderingContext2D, state: ChromeState) {
  const { time, date } = formatClockParts(state.now);
  const x = 32;
  const y = 32;
  const padX = 18;
  const padY = 12;

  ctx.save();
  ctx.font = "700 26px system-ui, -apple-system, Segoe UI, sans-serif";
  const timeW = ctx.measureText(time).width;
  const dateW = ctx.measureText(date).width;
  ctx.font = "700 16px system-ui";
  const w = Math.max(timeW, dateW) + padX * 2 + 48;
  const h = 70;

  ctx.fillStyle = BAR_BG;
  roundRect(ctx, x, y, w, h, 6);
  ctx.fill();
  ctx.strokeStyle = BRAND_BLUE;
  ctx.lineWidth = 2;
  roundRect(ctx, x, y, w, h, 6);
  ctx.stroke();

  // REC dot (always pulses; if recording, solid red)
  const dotX = x + 22;
  const dotY = y + h / 2;
  ctx.beginPath();
  ctx.arc(dotX, dotY, 7, 0, Math.PI * 2);
  if (state.recording) {
    const pulse = 0.6 + 0.4 * Math.sin(state.time / 260);
    ctx.fillStyle = `rgba(239,68,68,${pulse})`;
  } else {
    ctx.fillStyle = "rgba(239,68,68,0.55)";
  }
  ctx.fill();

  ctx.fillStyle = TEXT_WHITE;
  ctx.font = "700 24px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText(time, dotX + 18, dotY - 10);
  ctx.font = "600 15px system-ui";
  ctx.fillStyle = TEXT_DIM;
  ctx.fillText(date, dotX + 18, dotY + 12);

  if (state.recording) {
    ctx.font = "700 13px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = REC_RED;
    ctx.textAlign = "right";
    ctx.fillText(`REC ${formatElapsed(state.recordElapsedMs)}`, x + w - padX, y + h + 20);
    ctx.textAlign = "left";
  }
  ctx.restore();
}

function drawTopRightLogo(ctx: CanvasRenderingContext2D, state: ChromeState, W: number) {
  const text = state.showName;
  ctx.save();
  ctx.font = "900 48px system-ui, -apple-system, Segoe UI, sans-serif";
  const tw = ctx.measureText(text).width;
  const x = W - tw - 40;
  const y = 70;
  // Drop shadow
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.fillText(text, x + 2, y + 2);
  // Chrome-ish gradient
  const g = ctx.createLinearGradient(0, y - 40, 0, y + 10);
  g.addColorStop(0, "#f5f5f5");
  g.addColorStop(1, "#8f8f8f");
  ctx.fillStyle = g;
  ctx.fillText(text, x, y);
  // Green underline tick
  ctx.fillStyle = BRAND_BLUE;
  ctx.fillRect(x, y + 10, tw, 3);
  ctx.restore();
}

function drawTopicChip(ctx: CanvasRenderingContext2D, state: ChromeState, W: number) {
  if (state.topics.length === 0) return;
  const text = state.topics.slice(0, 4).join(", ");
  ctx.save();
  ctx.font = "600 16px system-ui, -apple-system, Segoe UI, sans-serif";
  const tw = Math.min(ctx.measureText(text).width, W * 0.35);
  const padX = 16;
  const padY = 10;
  const x = 32;
  const y = 130;
  ctx.fillStyle = "rgba(10,10,10,0.85)";
  roundRect(ctx, x, y, tw + padX * 2, 36, 4);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.3)";
  ctx.lineWidth = 1;
  roundRect(ctx, x, y, tw + padX * 2, 36, 4);
  ctx.stroke();
  ctx.fillStyle = TEXT_WHITE;
  ctx.textBaseline = "middle";
  // Truncate manually if too long
  let display = text;
  if (ctx.measureText(display).width > W * 0.35) {
    while (display.length > 4 && ctx.measureText(display + "…").width > W * 0.35) {
      display = display.slice(0, -1);
    }
    display = display + "…";
  }
  ctx.fillText(display, x + padX, y + 18);
  ctx.restore();
}

function drawSourceCard(
  ctx: CanvasRenderingContext2D,
  src: { title: string; domain: string; at: number },
  state: ChromeState,
  W: number,
) {
  const age = state.time - src.at;
  const lifetime = 6500;
  if (age > lifetime) return;
  const fadeIn = Math.min(1, age / 300);
  const fadeOut = Math.min(1, (lifetime - age) / 500);
  const alpha = Math.max(0, Math.min(fadeIn, fadeOut));

  ctx.save();
  ctx.globalAlpha = alpha;
  const w = 520;
  const h = 110;
  const x = W - w - 32;
  const y = 170;

  ctx.fillStyle = "rgba(10,10,10,0.92)";
  roundRect(ctx, x, y, w, h, 8);
  ctx.fill();
  ctx.strokeStyle = BRAND_BLUE;
  ctx.lineWidth = 2;
  roundRect(ctx, x, y, w, h, 8);
  ctx.stroke();

  // Label
  ctx.fillStyle = BRAND_BLUE;
  ctx.font = "700 14px system-ui";
  ctx.fillText("SOURCE", x + 20, y + 28);

  ctx.fillStyle = TEXT_WHITE;
  ctx.font = "700 18px system-ui, -apple-system, Segoe UI, sans-serif";
  const title = truncate(ctx, src.title, w - 40);
  ctx.fillText(title, x + 20, y + 58);

  ctx.fillStyle = TEXT_DIM;
  ctx.font = "500 15px system-ui";
  ctx.fillText(src.domain, x + 20, y + 88);
  ctx.restore();
}

function drawLowerThird(
  ctx: CanvasRenderingContext2D,
  state: ChromeState,
  W: number,
  H: number,
) {
  const barH = LOWER_THIRD_H;
  const y = H - barH - BOTTOM_PADDING;

  // Left logo block — sized to fit within the bar
  const logoSize = barH - 12;
  const logoX = 16;
  const logoY = y + 6;
  ctx.save();
  ctx.fillStyle = "#1a1a1a";
  ctx.beginPath();
  ctx.arc(logoX + logoSize / 2, logoY + logoSize / 2, logoSize / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = BRAND_BLUE;
  ctx.beginPath();
  ctx.arc(logoX + logoSize / 2, logoY + logoSize / 2, logoSize / 2 - 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#0a0a0a";
  ctx.beginPath();
  ctx.arc(logoX + logoSize / 2, logoY + logoSize / 2, logoSize / 2 - 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = BRAND_BLUE;
  ctx.beginPath();
  ctx.arc(logoX + logoSize / 2, logoY + logoSize / 2, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Green handle strip
  const stripX = logoX + logoSize + 8;
  const stripW = W - stripX - 24;
  const stripH = 36;
  ctx.save();
  ctx.fillStyle = BRAND_BLUE;
  ctx.fillRect(stripX, y, stripW, stripH);
  ctx.fillStyle = "#0a0a0a";
  ctx.font = "800 20px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.textBaseline = "middle";
  const handleText = `${state.personaLabel.toUpperCase()}${state.personaHandle ? "  " + state.personaHandle.toUpperCase() : ""}`;
  ctx.fillText(handleText, stripX + 16, y + stripH / 2);
  ctx.restore();

  // White title strip
  const titleY = y + stripH;
  const titleH = barH - stripH;
  ctx.save();
  ctx.fillStyle = "#f5f5f5";
  ctx.fillRect(stripX, titleY, stripW, titleH);
  ctx.fillStyle = "#0a0a0a";
  ctx.font = "900 34px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.textBaseline = "middle";
  const title = truncate(ctx, state.segmentTitle.toUpperCase(), stripW - 32);
  ctx.fillText(title, stripX + 16, titleY + titleH / 2);
  ctx.restore();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncate(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(out + "…").width > maxW) {
    out = out.slice(0, -1);
  }
  return out + "…";
}

export const LOWER_THIRD_HEIGHT = LOWER_THIRD_H;

export function drawChrome(
  ctx: CanvasRenderingContext2D,
  state: ChromeState,
  W: number,
  H: number,
) {
  drawScanlines(ctx, W, H);
  drawVignette(ctx, W, H);
  drawTopLeftClock(ctx, state);
  drawTopRightLogo(ctx, state, W);
  drawTopicChip(ctx, state, W);
  if (state.lastSearch) drawSourceCard(ctx, state.lastSearch, state, W);
  drawLowerThird(ctx, state, W, H);
}

export type ContentLayoutOpts = {
  W: number;
  H: number;
};

export type ContentLayout = {
  content: { x: number; y: number; w: number; h: number };
  cameraHost: { x: number; y: number; w: number; h: number };
  cameraGuest: { x: number; y: number; w: number; h: number };
};

export function computeContentLayout(opts: ContentLayoutOpts): ContentLayout {
  const { W, H } = opts;
  const topPad = 170;
  const bottomPad = 170;
  const sidePad = 32;
  const pipW = 340;
  const pipH = Math.round((pipW * 9) / 16); // 16:9
  const pipGap = 18;
  const colGap = 24;

  const cameraHost = { x: sidePad, y: topPad, w: pipW, h: pipH };
  const cameraGuest = {
    x: sidePad,
    y: topPad + pipH + pipGap,
    w: pipW,
    h: pipH,
  };
  const contentX = sidePad + pipW + colGap;
  const contentY = topPad;
  const contentW = W - contentX - sidePad;
  const contentH = H - topPad - bottomPad;

  return {
    cameraHost,
    cameraGuest,
    content: { x: contentX, y: contentY, w: contentW, h: contentH },
  };
}

export function drawContentPanel(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  box: { x: number; y: number; w: number; h: number },
  scrollY: number,
): { maxScroll: number } {
  ctx.save();
  ctx.fillStyle = "#f5f5f5";
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.strokeStyle = BRAND_BLUE;
  ctx.lineWidth = 3;
  ctx.strokeRect(box.x, box.y, box.w, box.h);

  let maxScroll = 0;

  if (img && img.complete && img.naturalWidth > 0) {
    // Fit image width to box width; crop vertically with scrollY.
    const scale = box.w / img.naturalWidth;
    const renderedH = img.naturalHeight * scale;
    maxScroll = Math.max(0, renderedH - box.h);
    const clampedScroll = Math.max(0, Math.min(scrollY, maxScroll));

    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    ctx.drawImage(img, box.x, box.y - clampedScroll, box.w, renderedH);
    ctx.restore();

    if (maxScroll > 0) {
      // Scrollbar on the right edge
      const trackX = box.x + box.w - 10;
      const trackY = box.y + 6;
      const trackH = box.h - 12;
      ctx.fillStyle = "rgba(0,0,0,0.08)";
      ctx.fillRect(trackX, trackY, 4, trackH);
      const thumbH = Math.max(24, trackH * (box.h / renderedH));
      const thumbY =
        trackY + (trackH - thumbH) * (clampedScroll / maxScroll);
      ctx.fillStyle = "rgba(46, 124, 246, 0.9)";
      ctx.fillRect(trackX, thumbY, 4, thumbH);
    }
  } else {
    ctx.fillStyle = "#888";
    ctx.font = "600 22px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      "No content loaded — paste or upload an image",
      box.x + box.w / 2,
      box.y + box.h / 2,
    );
    ctx.textAlign = "left";
  }
  ctx.restore();
  return { maxScroll };
}

export function drawCameraPanel(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  box: { x: number; y: number; w: number; h: number },
  sourceW: number,
  sourceH: number,
) {
  ctx.save();
  ctx.fillStyle = "#0a0a0a";
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.drawImage(source, 0, 0, sourceW, sourceH, box.x, box.y, box.w, box.h);
  ctx.strokeStyle = BRAND_BLUE;
  ctx.lineWidth = 3;
  ctx.strokeRect(box.x, box.y, box.w, box.h);
  ctx.restore();
}
