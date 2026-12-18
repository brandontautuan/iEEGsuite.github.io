import type { Electrode, Point } from "../types";
import type { Cortex } from "./cortex";

// One lateral camera coordinate system per hemisphere. These coordinates are
// derived from the reference mesh, never from a patient's scan.
export type XYZ = { x: number; y: number; z: number };
export type Wire = {
  id: string;
  name: string;
  color: string;
  side: number;
  entry: XYZ;
  target: XYZ;
  entryTile: number;
  targetTile: number;
  contactCount?: number;
};
export type WireView = { paths: Wire[]; skipped: string[]; opacity: number };
export type WireImage = { data: string; paths: Wire[] };
export type WireImages = { front: WireImage; left: WireImage; right: WireImage; top: WireImage };
export type WireExport = { view: WireView; images: (paths: Wire[]) => WireImages };

// A general marker has no implied anatomy. Start partway along an oblique
// line across the model, with both editable handles in the lateral view.
export function generalMarker(brain: Cortex, side: "L" | "R", electrodes: Electrode[]) {
  const mirror = (x: number) => side === "R" ? 1 - x : x;
  const occupied = electrodes.flatMap(e => e.type === "grid" ? [] :
    [e.type === "lateral-medial" ? e.entry : e.lateralStart]);
  let fallback: { entry: Point; target: Point } | undefined;
  for (const x of [0.22, 0.31, 0.15, 0.265, 0.35, 0.185]) {
    for (const y of [0.22, 0.3, 0.15, 0.36]) {
      const entry = { x: mirror(x), y };
      const used = occupied.some(p => Math.hypot(p.x - entry.x, p.y - entry.y) < 0.03);
      if (used && fallback) continue;
      const start = brain.locate(entry);
      const end = brain.locate({ x: mirror(x + (x > 0.25 ? -0.07 : 0.07)), y: y + 0.545 });
      if (!start || !end) continue;
      const axis = brain.wireLength({ entry: start, target: end, targetTile: side === "L" ? 0 : 1 });
      const points = { entry, target: axis.at(axis.value * 0.55) };
      if (!used) return points;
      fallback ??= points;
    }
  }
  return fallback;
}

export function wireCaption(paths: Wire[]) {
  return paths.some(p => p.contactCount)
    ? "Schematic leads and contacts on a reference brain"
    : "Schematic paths on a reference brain";
}

export function resolveWires(
  electrodes: Electrode[], opacity: number, locate: (point: Point) => XYZ | null
): WireView {
  const paths: Wire[] = [], skipped: string[] = [];
  for (const e of electrodes) {
    if (e.type === "grid" || e.showTarget === false) continue;
    const [a, b] = e.type === "lateral-medial" ? [e.entry, e.target] : [e.lateralStart, e.lateralEnd];
    const entry = locate(a), target = locate(b);
    const side = a.x >= 0.5 ? 1 : 0;
    if (!entry || !target || (b.x >= 0.5) !== (side === 1)
      || Math.hypot(entry.x-target.x, entry.y-target.y, entry.z-target.z) < 1e-6) {
      skipped.push(e.name);
      continue;
    }
    paths.push({
      id: e.id, name: e.name, color: e.color, side, entry, target, contactCount: e.contactCount,
      entryTile: side + (a.y >= 0.5 ? 2 : 0), targetTile: side + (b.y >= 0.5 ? 2 : 0),
    });
  }
  return { paths, skipped, opacity };
}

export function projectWire(wire: Wire, project: (p: XYZ) => XYZ): Wire {
  return { ...wire, entry: project(wire.entry), target: project(wire.target) };
}

// Render a round lead with a colored jacket. XY are projected pixels, while
// the original Z and the cortex depth buffer are in template units.
export function compositeWires(
  frame: { image: ImageData; depth: Float32Array }, paths: Wire[], opacity: number, pixelsPerUnit: number,
  output: ImageData, wireDepth: Float32Array, selectedWire?: string,
) {
  const { width, height, data } = output;
  // Schematic width, scaled with the brain when zooming.
  const radius = 0.9 * pixelsPerUnit;
  const skin = frame.image.data;
  const white = 255 * (1 - opacity);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = white + skin[i] * opacity;
    data[i+1] = white + skin[i+1] * opacity;
    data[i+2] = white + skin[i+2] * opacity;
    data[i+3] = 255;
  }
  wireDepth.fill(-Infinity);
  for (const { id, entry: a, target: b, color, contactCount } of paths) {
    // Change contrast only. Keep the same diameter, contacts and depth at crossings.
    const selected = selectedWire !== undefined && selectedWire === id;
    const muted = selectedWire !== undefined && !selected;
    const occlusion = selected ? opacity * opacity : opacity;
    const rgb = parseInt(color.replace("#", ""), 16);
    const channels = [rgb >> 16 & 255, rgb >> 8 & 255, rgb & 255];
    const dx = b.x-a.x, dy = b.y-a.y, dz = (b.z-a.z) * pixelsPerUnit;
    const span = Math.hypot(dx, dy);
    const length = Math.hypot(span, dz);
    if (!length) continue;
    const tilt = dz / length, flat = span / length;
    const ux = span ? dx/span : 1, uy = span ? dy/span : 0;
    // The planner knows only two endpoints. Bands are illustrative and
    // appear only for a supplied count. Keep them in model space, with
    // room at each end for the entry and target symbols.
    const count = contactCount && Number.isSafeInteger(contactCount) && contactCount > 0 ? contactCount : 0;
    const pitch = count ? length * 0.8 / count : 0;
    const halfBand = Math.min(pitch * 0.23, radius * 1.55);
    const contrast = Math.min(1, Math.max(0, pitch * flat - 1));
    const x0 = Math.max(0, Math.floor(Math.min(a.x,b.x) - radius - 1));
    const x1 = Math.min(width-1, Math.ceil(Math.max(a.x,b.x) + radius + 1));
    const y0 = Math.max(0, Math.floor(Math.min(a.y,b.y) - radius - 1));
    const y1 = Math.min(height-1, Math.ceil(Math.max(a.y,b.y) + radius + 1));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const u = x + 0.5 - a.x, v = y + 0.5 - a.y;
        const along = ux*u + uy*v, across = ux*v - uy*u;
        const beyond = along < 0 ? along : Math.max(0, along - span);
        const d2 = across*across + beyond*beyond;
        if (d2 > (radius+0.5)**2) continue;
        // Intersect the viewing ray with the near wall of the cylinder,
        // falling back to a rounded end cap for end-on views.
        const chord = Math.sqrt(Math.max(0, radius*radius - across*across));
        const s = flat > 1e-8 ? (along + tilt*chord) / flat : (dz > 0 ? length : 0);
        const t = Math.min(length, Math.max(0, s));
        const longitudinal = along - t*flat;
        const nz = (t === 0 || t === length)
          ? Math.sqrt(Math.max(0, radius*radius - across*across - longitudinal*longitudinal))
          : flat*chord;
        const z = a.z + (t*tilt + nz) / pixelsPerUnit;
        const index = y*width + x;
        if (z < wireDepth[index]) continue;
        wireDepth[index] = z;
        const behind = Math.max(0, frame.depth[index] - z);
        const cover = occlusion * Math.min(1, behind / 4);
        const edge = Math.min(1, radius + 0.5 - Math.sqrt(d2));
        const nx = longitudinal*ux - across*uy, ny = longitudinal*uy + across*ux;
        const light = Math.max(0, (0.82*nz - 0.32*nx - 0.47*ny) / radius);
        const shade = 0.24 + 0.74*light;
        const glint = 110 * Math.max(0, (0.945*nz - 0.16*nx - 0.28*ny) / radius) ** 22;
        // Evaluate the closest band directly, even for very dense plans.
        // Fade unresolved gaps to avoid false stripes on a foreshortened lead.
        const f = t - 0.1*length;
        const band = contrast && f >= 0 && f < 0.8*length
          ? contrast * Math.min(1, Math.max(0, (halfBand - Math.abs(f % pitch - pitch/2))*flat + 0.5))
          : 0;
        const silver = 30 + 128*light + 1.4*glint;
        for (let channel = 0; channel < 3; channel++) {
          const i = index*4 + channel;
          const jacket = channels[channel]*shade + glint;
          const shaft = jacket + band*(silver + channel*7 - jacket);
          const lead = shaft*(1-cover) + skin[i]*cover;
          const tone = muted ? 0.5 * (lead + white + skin[i]*opacity) : lead;
          data[i] += edge * (tone - data[i]);
        }
      }
    }
  }
  return output;
}

// Fixed axis images have no SVG overlay. Paint the X last so it remains
// readable over the entry when the shaft points towards the camera.
export function drawWireEnds(ctx: CanvasRenderingContext2D, paths: Wire[], radius: number) {
  ctx.save();
  ctx.lineCap = "round";
  for (const { color, entry, target } of paths) {
    ctx.beginPath();
    ctx.arc(entry.x, entry.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = radius * 0.22;
    ctx.strokeStyle = "#fff";
    ctx.stroke();
    ctx.beginPath();
    for (const sign of [-1, 1]) {
      const r = radius * 0.76;
      ctx.moveTo(target.x - r, target.y - r * sign);
      ctx.lineTo(target.x + r, target.y + r * sign);
    }
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = radius * 0.95;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = radius * 0.55;
    ctx.stroke();
  }
  ctx.restore();
}
