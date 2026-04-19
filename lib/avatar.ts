export type AvatarState = {
  cx: number;
  cy: number;
  vx: number;
  amp: number;
  talking: boolean;
  time: number;
};

// Sprite grid dimensions (native pixels, before scaling)
const SPRITE_W = 14;
const SPRITE_H = 16;
const PIXEL_SIZE = 9;

// Palette — soft powder blue
const BODY = "#7CB5DB";
const BODY_TALK = "#A6D5EE";
const SHADOW = "#3A6A8E";
const HIGHLIGHT = "#CDE7F5";
const DARK = "#0E1A28";
const WHITE = "#FFFFFF";

function pixel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  s: number,
  ox: number,
  oy: number,
) {
  ctx.fillStyle = color;
  ctx.fillRect(ox + x * s, oy + y * s, s, s);
}

function rect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  s: number,
  ox: number,
  oy: number,
) {
  ctx.fillStyle = color;
  ctx.fillRect(ox + x * s, oy + y * s, w * s, h * s);
}

export function drawAvatar(ctx: CanvasRenderingContext2D, state: AvatarState) {
  const s = PIXEL_SIZE;
  const totalW = SPRITE_W * s;
  const totalH = SPRITE_H * s;
  const moving = Math.abs(state.vx) > 0.6;
  const facingLeft = state.vx < -0.6;

  // Idle bob: breathe-like tiny up-down
  const bob = moving ? Math.floor(Math.sin(state.time / 140) * 2) : Math.floor(Math.sin(state.time / 700) * 1);
  const ox0 = state.cx - totalW / 2;
  const oy0 = state.cy - totalH / 2 + bob;

  // Ground shadow
  ctx.save();
  const shadowCx = state.cx;
  const shadowCy = state.cy + totalH / 2 + s * 0.8;
  const shadowR = totalW * 0.45;
  const grad = ctx.createRadialGradient(shadowCx, shadowCy, 0, shadowCx, shadowCy, shadowR);
  grad.addColorStop(0, "rgba(0,0,0,0.55)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(shadowCx, shadowCy, shadowR, shadowR * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Cool cyan glow behind character when talking
  if (state.talking) {
    const glowR = totalW * 0.9 + state.amp * 40;
    const g = ctx.createRadialGradient(state.cx, state.cy, 0, state.cx, state.cy, glowR);
    g.addColorStop(0, `rgba(186, 230, 253, ${0.25 + state.amp * 0.3})`);
    g.addColorStop(0.6, "rgba(103, 232, 249, 0.1)");
    g.addColorStop(1, "rgba(59, 130, 246, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(state.cx - glowR, state.cy - glowR, glowR * 2, glowR * 2);
  }

  ctx.save();
  ctx.imageSmoothingEnabled = false;

  // Apply mirror transform for facing left
  let ox = ox0;
  const oy = oy0;
  if (facingLeft) {
    ctx.translate(state.cx * 2, 0);
    ctx.scale(-1, 1);
    ox = state.cx * 2 - (ox0 + totalW);
  }

  const body = state.talking ? BODY_TALK : BODY;

  // Body silhouette (approximates rounded form)
  rect(ctx, 2, 0, 10, 1, body, s, ox, oy);
  rect(ctx, 1, 1, 12, 1, body, s, ox, oy);
  rect(ctx, 0, 2, 14, 10, body, s, ox, oy);
  rect(ctx, 1, 12, 12, 1, body, s, ox, oy);

  // Top highlight (gives dimensionality)
  rect(ctx, 2, 2, 3, 1, HIGHLIGHT, s, ox, oy);
  pixel(ctx, 3, 3, HIGHLIGHT, s, ox, oy);

  // Eyes
  rect(ctx, 3, 5, 2, 2, WHITE, s, ox, oy);
  rect(ctx, 9, 5, 2, 2, WHITE, s, ox, oy);
  // Pupils (slight asymmetry toward direction)
  const pupilDx = 1;
  pixel(ctx, 3 + pupilDx, 6, DARK, s, ox, oy);
  pixel(ctx, 9 + pupilDx, 6, DARK, s, ox, oy);

  // Blink every ~5s
  const blinkPhase = (state.time % 5000) / 5000;
  if (blinkPhase > 0.98) {
    rect(ctx, 3, 5, 2, 2, body, s, ox, oy);
    rect(ctx, 9, 5, 2, 2, body, s, ox, oy);
    rect(ctx, 3, 6, 2, 1, DARK, s, ox, oy);
    rect(ctx, 9, 6, 2, 1, DARK, s, ox, oy);
  }

  // Mouth
  const mouthY = 9;
  const mouthX = 4;
  const mouthW = 6;
  if (state.talking && state.amp > 0.05) {
    const mouthH = Math.max(1, Math.min(3, Math.round(state.amp * 4)));
    rect(ctx, mouthX, mouthY, mouthW, mouthH, DARK, s, ox, oy);
    // tongue pixel for opened mouth
    if (mouthH >= 2) {
      rect(ctx, mouthX + 1, mouthY + mouthH - 1, mouthW - 2, 1, "#4677A1", s, ox, oy);
    }
  } else {
    rect(ctx, mouthX + 1, mouthY, mouthW - 2, 1, DARK, s, ox, oy);
  }

  // Legs — walk cycle when moving
  const walkPhase = moving ? Math.floor(state.time / 140) % 2 : 0;
  const leftDown = walkPhase === 0 || !moving;
  const rightDown = walkPhase === 1 || !moving;

  const leftLegX = 3;
  const rightLegX = 9;
  const legTop = 13;

  const leftLegH = leftDown ? 3 : 2;
  const rightLegH = rightDown ? 3 : 2;

  rect(ctx, leftLegX, legTop, 2, leftLegH, body, s, ox, oy);
  rect(ctx, rightLegX, legTop, 2, rightLegH, body, s, ox, oy);

  // Foot caps (darker pixel at the bottom)
  if (leftDown) rect(ctx, leftLegX, legTop + leftLegH - 1, 2, 1, SHADOW, s, ox, oy);
  if (rightDown) rect(ctx, rightLegX, legTop + rightLegH - 1, 2, 1, SHADOW, s, ox, oy);

  ctx.restore();
}
