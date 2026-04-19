// Pixel-art office scene drawn in "unflipped" world space where the safe
// side (opposite the person) is the right half of the canvas. When the
// person is on the right, callers pass flipped=true and we mirror the
// whole scene horizontally around the canvas center.

const S = 7; // 1 sprite pixel = 7 canvas px

// Palette
const WOOD = "#8B6B4F";
const WOOD_DARK = "#5C4530";
const WOOD_HL = "#B08965";
const METAL = "#5C6772";
const METAL_DARK = "#333B44";
const SCREEN_DIM = "#1E3454";
const SCREEN_ON = "#4EA8DE";
const SCREEN_HI = "#A5D8FF";
const SCREEN_TEXT = "#7EC7F5";
const LAMP_BASE = "#3B434C";
const LAMP_WARM = "#FFD166";
const MAT_A = "#7FA893";
const MAT_B = "#5A7E6B";
const MAT_STRAP = "#3F5A4C";
const CUP = "#E8DCC3";
const CUP_DARK = "#9B8F77";
const COFFEE = "#3E2418";
const KEYBOARD = "#2A3340";
const KEY = "#4B5767";
const PLANT_POT = "#8A5A3E";
const PLANT_POT_DARK = "#5C3B28";
const LEAF_A = "#4E8C5A";
const LEAF_B = "#2F6038";

export type StationId = "desk" | "yoga" | "coffee";

// Coordinates are in unflipped canvas space (safe side = right).
export const STATIONS: Record<StationId, { furnitureX: number; avatarX: number }> = {
  yoga:   { furnitureX: 1340, avatarX: 1340 },
  coffee: { furnitureX: 1560, avatarX: 1490 },
  desk:   { furnitureX: 1800, avatarX: 1720 },
};

const FLOOR_Y = 965; // baseline = top of the lower-third bar (stations sit on it)

function px(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  sx: number,
  sy: number,
  w: number,
  h: number,
  color: string,
) {
  ctx.fillStyle = color;
  ctx.fillRect(ox + sx * S, oy + sy * S, w * S, h * S);
}

function drawDesk(
  ctx: CanvasRenderingContext2D,
  cx: number,
  researching: boolean,
  time: number,
) {
  const width = 22;
  const ox = cx - (width / 2) * S;
  const oy = FLOOR_Y;

  // Legs
  px(ctx, ox, oy, 1, -7, 2, 7, WOOD_DARK);
  px(ctx, ox, oy, 19, -7, 2, 7, WOOD_DARK);
  // Cross brace
  px(ctx, ox, oy, 3, -3, 16, 1, WOOD_DARK);

  // Tabletop
  px(ctx, ox, oy, 0, -9, width, 2, WOOD);
  px(ctx, ox, oy, 1, -9, width - 2, 1, WOOD_HL);
  px(ctx, ox, oy, 0, -7, width, 1, WOOD_DARK);

  // Keyboard on desk
  px(ctx, ox, oy, 7, -10, 8, 1, KEYBOARD);
  px(ctx, ox, oy, 7, -10, 8, 1, KEYBOARD);
  // Key highlights
  for (let i = 0; i < 4; i++) {
    px(ctx, ox, oy, 7 + i * 2, -10, 1, 1, KEY);
  }

  // Mouse
  px(ctx, ox, oy, 16, -10, 2, 1, KEY);

  // Monitor stand
  px(ctx, ox, oy, 10, -11, 2, 2, METAL_DARK);
  px(ctx, ox, oy, 9, -12, 4, 1, METAL);

  // Monitor frame
  px(ctx, ox, oy, 4, -20, 14, 8, METAL_DARK);
  px(ctx, ox, oy, 5, -19, 12, 6, METAL);

  // Screen
  const screen = researching
    ? Math.floor(time / 140) % 2 === 0
      ? SCREEN_ON
      : SCREEN_HI
    : SCREEN_DIM;
  px(ctx, ox, oy, 6, -18, 10, 4, screen);
  // Scanlines / fake text
  if (researching) {
    px(ctx, ox, oy, 7, -17, 5, 1, SCREEN_HI);
    px(ctx, ox, oy, 7, -16, 7, 1, SCREEN_TEXT);
    px(ctx, ox, oy, 7, -15, 4, 1, SCREEN_TEXT);
  } else {
    px(ctx, ox, oy, 10, -16, 2, 1, SCREEN_TEXT);
  }

  // Desk lamp
  const lampX = 18;
  px(ctx, ox, oy, lampX, -10, 2, 1, LAMP_BASE);
  px(ctx, ox, oy, lampX + 1, -13, 1, 3, LAMP_BASE);
  px(ctx, ox, oy, lampX - 1, -15, 3, 2, LAMP_BASE);
  px(ctx, ox, oy, lampX, -14, 2, 1, LAMP_WARM);

  // Warm lamp pool
  ctx.save();
  const lampCx = ox + (lampX + 1) * S;
  const lampCy = oy - 14 * S;
  const lampG = ctx.createRadialGradient(lampCx, lampCy + 20, 0, lampCx, lampCy + 20, 110);
  lampG.addColorStop(0, "rgba(255, 209, 102, 0.45)");
  lampG.addColorStop(1, "rgba(255, 209, 102, 0)");
  ctx.fillStyle = lampG;
  ctx.fillRect(lampCx - 110, lampCy - 30, 220, 140);
  ctx.restore();

  // Screen glow when researching
  if (researching) {
    ctx.save();
    const pulse = 0.45 + 0.2 * Math.sin(time / 280);
    ctx.globalAlpha = pulse;
    const sxc = ox + 11 * S;
    const syc = oy - 16 * S;
    const g = ctx.createRadialGradient(sxc, syc, 0, sxc, syc, 180);
    g.addColorStop(0, SCREEN_HI);
    g.addColorStop(0.5, "rgba(78, 168, 222, 0.35)");
    g.addColorStop(1, "rgba(165, 216, 255, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(sxc - 180, syc - 120, 360, 240);
    ctx.restore();
  }
}

function drawYogaMat(ctx: CanvasRenderingContext2D, cx: number, time: number) {
  const width = 22;
  const ox = cx - (width / 2) * S;
  const oy = FLOOR_Y;

  // Shadow under mat
  ctx.save();
  ctx.globalAlpha = 0.25;
  const shG = ctx.createRadialGradient(cx, oy + 4, 0, cx, oy + 4, width * S * 0.6);
  shG.addColorStop(0, "rgba(0,0,0,0.6)");
  shG.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = shG;
  ctx.beginPath();
  ctx.ellipse(cx, oy + 4, width * S * 0.6, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Mat body (flat, slight perspective — 2 rows thick)
  px(ctx, ox, oy, 0, -2, width, 2, MAT_A);
  px(ctx, ox, oy, 0, 0, width, 1, MAT_B);

  // Rolled-up pad on the left end (suggests it's rollable)
  px(ctx, ox, oy, -2, -3, 3, 3, MAT_B);
  px(ctx, ox, oy, -2, -3, 3, 1, MAT_A);
  // Strap
  px(ctx, ox, oy, -1, -2, 1, 1, MAT_STRAP);

  // A few dashes along the mat for texture
  for (let i = 3; i < width - 2; i += 3) {
    px(ctx, ox, oy, i, -1, 1, 1, MAT_B);
  }

  // Incense / candle wisp at the right end — optional zen touch
  const wisp = Math.floor(time / 420) % 3;
  ctx.save();
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = "#f5efe3";
  for (let i = 0; i < 2; i++) {
    ctx.fillRect(ox + (width - 2 + (i % 2)) * S, oy - (6 + wisp + i * 2) * S, S, S);
  }
  ctx.restore();

  // Small candle base
  px(ctx, ox, oy, width - 2, -3, 2, 1, WOOD_DARK);
  px(ctx, ox, oy, width - 2, -4, 2, 1, LAMP_WARM);
}

function drawCoffeeTable(ctx: CanvasRenderingContext2D, cx: number, time: number) {
  const width = 11;
  const ox = cx - (width / 2) * S;
  const oy = FLOOR_Y;

  // Shadow
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.beginPath();
  ctx.ellipse(cx, oy + 2, width * S * 0.45, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Legs
  px(ctx, ox, oy, 1, -5, 1, 5, WOOD_DARK);
  px(ctx, ox, oy, 9, -5, 1, 5, WOOD_DARK);
  // Tabletop
  px(ctx, ox, oy, 0, -6, width, 1, WOOD);
  px(ctx, ox, oy, 0, -7, width, 1, WOOD_HL);

  // Potted plant on left
  px(ctx, ox, oy, 1, -9, 2, 2, PLANT_POT);
  px(ctx, ox, oy, 1, -9, 2, 1, PLANT_POT_DARK);
  px(ctx, ox, oy, 0, -11, 4, 2, LEAF_A);
  px(ctx, ox, oy, 1, -12, 2, 1, LEAF_B);
  px(ctx, ox, oy, 0, -10, 1, 1, LEAF_B);
  px(ctx, ox, oy, 3, -10, 1, 1, LEAF_B);

  // Coffee cup
  const cupX = 6;
  px(ctx, ox, oy, cupX, -10, 3, 3, CUP);
  px(ctx, ox, oy, cupX, -7, 3, 1, CUP_DARK);
  // Handle
  px(ctx, ox, oy, cupX + 3, -9, 1, 1, CUP);
  px(ctx, ox, oy, cupX + 3, -8, 1, 1, CUP_DARK);
  // Coffee top
  px(ctx, ox, oy, cupX + 1, -10, 1, 1, COFFEE);

  // Steam (animated)
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = "#f5f5f5";
  const basePhase = time / 340;
  for (let i = 0; i < 3; i++) {
    const t = basePhase + i * 0.6;
    const off = Math.sin(t) * 1.2;
    const up = (t % 1) * 4;
    ctx.fillRect(
      ox + (cupX + 1 + off) * S,
      oy - (11 + up + i) * S,
      S,
      S,
    );
  }
  ctx.restore();
}

export function drawOffice(
  ctx: CanvasRenderingContext2D,
  opts: {
    flipped: boolean;
    researching: boolean;
    time: number;
    canvasW: number;
  },
) {
  const { flipped, researching, time, canvasW } = opts;

  ctx.save();
  ctx.imageSmoothingEnabled = false;

  if (flipped) {
    ctx.translate(canvasW, 0);
    ctx.scale(-1, 1);
  }

  // Back to front
  drawYogaMat(ctx, STATIONS.yoga.furnitureX, time);
  drawCoffeeTable(ctx, STATIONS.coffee.furnitureX, time);
  drawDesk(ctx, STATIONS.desk.furnitureX, researching, time);

  ctx.restore();
}

export function stationCanvasX(
  stationId: StationId,
  flipped: boolean,
  canvasW: number,
): number {
  const x = STATIONS[stationId].avatarX;
  return flipped ? canvasW - x : x;
}

export const STATION_IDS: StationId[] = ["yoga", "coffee", "desk"];
