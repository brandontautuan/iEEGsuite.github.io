import { viewport, type Focus } from "./brainViewport";
import { REF_W } from "./constants";
import { quadrant } from "./cortex";
import { canvasHeight } from "./figures";
import { depthMarks, type ProjectedElectrode } from "./useCortex";
import type { Point } from "../types";

const width = REF_W, height = canvasHeight("3d");
type Box = { x: number; y: number; w: number; h: number }; // Center and half extents
type Label = { center: Point; leader?: Point };

// In a focused camera, separate overlapping glyphs without changing their
// 3D positions. Keep the primary editable handles in place whenever possible.
export function separateDepthMarks(electrodes: ProjectedElectrode[], focus: Focus, radius: number) {
  const { x, y, size } = viewport(focus);
  const left = x * width, top = y * height, right = (x + size) * width, bottom = (y + size) * height;
  const points = electrodes.flatMap(e => {
    if (e.type === "grid") return [];
    const { entries, targets } = depthMarks(e, true, false);
    return [...entries, ...targets];
  }).filter(({ point }) => quadrant(point) === focus.tile &&
    point.x * width >= left && point.x * width <= right &&
    point.y * height >= top && point.y * height <= bottom)
    .sort((a, b) => Number(a.reference) - Number(b.reference));
  const positions = new Map<Point, Point>();
  const occupied: Point[] = [];
  const overlaps = (a: Point, b: Point) =>
    Math.abs((a.x - b.x) * width) < radius * 2 &&
    Math.abs((a.y - b.y) * height) < radius * 2;
  for (const { point } of points) {
    if (!occupied.some(p => overlaps(point, p))) {
      occupied.push(point);
      continue;
    }
    let display: Point | undefined;
    for (let ring = 1; ring <= 5 && !display; ring++) {
      for (let i = 0; i < 8; i++) {
        const angle = i * Math.PI / 4;
        const distance = (radius * 2 + 2 / focus.zoom) * ring;
        const cx = point.x * width + Math.round(Math.cos(angle)) * distance;
        const cy = point.y * height + Math.round(Math.sin(angle)) * distance;
        if (cx < left + radius || cx > right - radius || cy < top + radius || cy > bottom - radius) continue;
        const candidate = { x: cx / width, y: cy / height };
        if (occupied.some(p => overlaps(candidate, p)) ||
          points.some(p => p.point !== point && overlaps(candidate, p.point))) continue;
        display = candidate;
        break;
      }
    }
    if (display) positions.set(point, display);
    occupied.push(display ?? point);
  }
  return positions;
}

function crosses(box: Box, [a,b]: Point[]) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const x = box.x - (a.x + b.x)/2, y = box.y - (a.y + b.y)/2;
  // Separating axes for a line segment and an axis-aligned rectangle.
  return Math.abs(x) <= box.w + Math.abs(dx)/2 && Math.abs(y) <= box.h + Math.abs(dy)/2
    && Math.abs(x*dy - y*dx) <= box.w*Math.abs(dy) + box.h*Math.abs(dx);
}

// Only label positions change. Reserve both endpoints before placing any name,
// including the read-only projection in the opposite camera.
export function depthLabels(electrodes: ProjectedElectrode[], font: number, radius: number, focus?: Focus | null,
  positions?: Map<Point, Point>) {
  const placed = new Map<Point, Label>();
  const blocked: Box[] = [];
  const paths: Point[][] = [];
  const labels: { point: Point; display: Point; below: boolean; name: string }[] = [];
  const px = (p: Point) => ({ x: p.x * width, y: p.y * height });
  const normalized = (x: number, y: number) => ({ x: x / width, y: y / height });
  for (const e of electrodes) {
    if (e.type === "grid") continue;
    const { entries, targets, lines } = depthMarks(e, true, false);
    for (const { point, label, below } of [...entries, ...targets]) {
      if (focus && quadrant(point) !== focus.tile) continue;
      blocked.push({ ...px(point), w: radius, h: radius });
      const display = positions?.get(point) ?? point;
      if (display !== point) blocked.push({ ...px(display), w: radius, h: radius });
      if (label || display !== point) labels.push({ point, display, below, name: e.name });
    }
    for (const { entry, target } of lines) paths.push([px(entry), px(target)]);
  }

  for (const { point, display, below, name } of labels) {
    const tile = quadrant(point);
    const bounds = viewport(focus ?? { tile, x: 0, y: 0, zoom: 1 });
    const left = bounds.x * width, top = bounds.y * height;
    const right = left + bounds.size * width, bottom = top + bounds.size * height;
    const { x, y } = px(display);
    if (x < left || x > right || y < top || y > bottom) continue;
    // IBM Plex Mono advances by 0.6 em. Include the white stroke and room
    // for the slightly taller SVG text bounds used by WebKit.
    const w = font * (0.31 * name.length + 0.19), h = font * 0.69;
    const fits = (cx: number, cy: number) => cx-w >= left && cx+w <= right && cy-h >= top && cy+h <= bottom
      && !blocked.some(b => Math.abs(cx-b.x) < w+b.w-1e-6 && Math.abs(cy-b.y) < h+b.h-1e-6);
    const vertical = below ? 1 : -1;
    const horizontal = x < (left + right) / 2 ? -1 : 1;
    // Start close to the handle. Search outward only for tight clusters.
    const directions = [[0,vertical],[0,-vertical],[horizontal,0],[-horizontal,0],
      [horizontal,vertical],[-horizontal,vertical],[horizontal,-vertical],[-horizontal,-vertical]];
    let best: Box | undefined;
    let score = Infinity;
    for (let ring = 0; ring < 10 && !best; ring++) {
      for (const [dx, dy] of directions) {
        const cx = x + dx * (radius + w + ring * font);
        const cy = y + dy * (radius + h + ring * font);
        if (!fits(cx, cy)) continue;
        const box = { x: cx, y: cy, w, h };
        const cost = paths.some(path => crosses(box, path)) ? 1 : 0;
        if (cost < score) { best = box; score = cost; }
        if (!score) break;
      }
    }
    // A very dense cluster may occupy all eight directions. Use the closest
    // remaining space in this camera, with a leader back to the marker.
    if (!best) {
      for (let cy = top+h; cy <= bottom-h; cy += h) {
        for (let cx = left+w; cx <= right-w; cx += h) {
          const distance = (cx-x)**2 + (cy-y)**2;
          if (distance >= score || !fits(cx, cy)) continue;
          best = { x: cx, y: cy, w, h };
          score = distance;
        }
      }
    }
    if (!best) continue;
    blocked.push(best);
    const dx = best.x - x, dy = best.y - y;
    const t = 1 - Math.min(w / Math.abs(dx), h / Math.abs(dy));
    const leader = t * Math.hypot(dx,dy) > radius + font * 0.8 ? normalized(x + dx*t, y + dy*t) : undefined;
    placed.set(point, { center: normalized(best.x, best.y), leader });
  }
  return placed;
}
