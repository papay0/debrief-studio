export type OrbState = {
  cx: number;
  cy: number;
  baseRadius: number;
  amp: number;
  talking: boolean;
};

export function drawOrb(ctx: CanvasRenderingContext2D, s: OrbState) {
  const t = performance.now();
  const r = s.baseRadius * (1 + s.amp * 0.12);

  ctx.save();

  const haloR = r * 2.6;
  const halo = ctx.createRadialGradient(s.cx, s.cy, 0, s.cx, s.cy, haloR);
  halo.addColorStop(0, "rgba(167, 139, 250, 0.28)");
  halo.addColorStop(0.35, "rgba(129, 140, 248, 0.12)");
  halo.addColorStop(1, "rgba(99, 102, 241, 0)");
  ctx.fillStyle = halo;
  ctx.fillRect(s.cx - haloR, s.cy - haloR, haloR * 2, haloR * 2);

  const coreR = r * 1.25;
  const core = ctx.createRadialGradient(s.cx, s.cy, 0, s.cx, s.cy, coreR);
  core.addColorStop(0, "rgba(245, 243, 255, 0.95)");
  core.addColorStop(0.3, "rgba(196, 181, 253, 0.75)");
  core.addColorStop(0.65, "rgba(139, 92, 246, 0.35)");
  core.addColorStop(1, "rgba(76, 29, 149, 0)");
  ctx.fillStyle = core;
  ctx.fillRect(s.cx - coreR, s.cy - coreR, coreR * 2, coreR * 2);

  ctx.globalCompositeOperation = "lighter";

  const sx1 = s.cx + Math.cos(t / 1900) * r * 0.28;
  const sy1 = s.cy + Math.sin(t / 2300) * r * 0.22;
  const sr1 = r * 0.85;
  const shimmer1 = ctx.createRadialGradient(sx1, sy1, 0, sx1, sy1, sr1);
  shimmer1.addColorStop(0, "rgba(253, 186, 116, 0.42)");
  shimmer1.addColorStop(0.55, "rgba(251, 146, 60, 0.1)");
  shimmer1.addColorStop(1, "rgba(249, 115, 22, 0)");
  ctx.fillStyle = shimmer1;
  ctx.fillRect(sx1 - sr1, sy1 - sr1, sr1 * 2, sr1 * 2);

  const sx2 = s.cx + Math.cos(t / 2700 + 2) * r * 0.22;
  const sy2 = s.cy + Math.sin(t / 1500 + 1) * r * 0.26;
  const sr2 = r * 0.7;
  const shimmer2 = ctx.createRadialGradient(sx2, sy2, 0, sx2, sy2, sr2);
  shimmer2.addColorStop(0, "rgba(103, 232, 249, 0.32)");
  shimmer2.addColorStop(0.6, "rgba(34, 211, 238, 0.08)");
  shimmer2.addColorStop(1, "rgba(6, 182, 212, 0)");
  ctx.fillStyle = shimmer2;
  ctx.fillRect(sx2 - sr2, sy2 - sr2, sr2 * 2, sr2 * 2);

  ctx.globalCompositeOperation = "source-over";

  ctx.fillStyle = "rgba(244, 244, 245, 0.7)";
  ctx.font = "500 22px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText("CLAUDIO", s.cx, s.cy + s.baseRadius * 1.6);

  ctx.restore();
}
