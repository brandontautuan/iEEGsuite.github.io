import type { Point } from "../types";
import type { Focus } from "./brainViewport";
import { compositeWires, drawWireEnds, projectWire, type Wire, type XYZ, type WireView, type WireImages } from "./depthWires";

// Each tile uses an orthographic camera. Keep the original planner's convention
// of anterior toward the outside edge, including the mirrored medial views.
export const W = 1024, H = 620;
export const home = { yaw: 0, pitch: 0 };
export type Angle = typeof home;
type Mesh = { xyz: Int16Array; normals: Int8Array; light: Uint8Array; faces: Uint16Array };

async function loadMeshes(): Promise<Mesh[]> {
  const response = await fetch(`${import.meta.env.BASE_URL}cortex/fsaverage6.bin`);
  if (!response.ok) throw new Error("Unable to load the cortical surfaces");
  const data = await response.arrayBuffer();
  // Both fsaverage6 hemispheres share the same topology. See public/cortex/NOTICE.txt.
  const [vertices, triangles] = new Uint32Array(data, 0, 2);
  if (vertices !== 40962 || triangles !== 81920 || data.byteLength !== 8 + triangles * 6 + vertices * 20) {
    throw new Error("Invalid cortical surface file");
  }
  const faces = new Uint16Array(data, 8, triangles * 3);
  return [0, 1].map(side => {
    const offset = 8 + faces.byteLength + side * vertices * 10;
    return {
      xyz: new Int16Array(data, offset, vertices * 3),
      normals: new Int8Array(data, offset + vertices * 6, vertices * 3),
      light: new Uint8Array(data, offset + vertices * 9, vertices),
      faces,
    };
  });
}

// A soft, warm grayscale ramp keeps colored electrodes distinct from the folds.
const palette = Uint32Array.from({ length: 256 }, (_, i) => {
  const t = i / 255;
  const r = Math.round(51 + 204 * t);
  const g = Math.round(39 + 212 * t ** 1.12);
  const b = Math.round(48 + 200 * t ** 1.22);
  return (255 << 24) | (b << 16) | (g << 8) | r;
});

// The old drawing's three guides, expressed as planes in the reference
// mesh. Both hemispheres and all cameras use the same three positions.
const anteriorCenter = -17.6, superiorCenter = 15.4;
const anteriorGuide = 4, posteriorGuide = -42, horizontalGuide = -1;

function rotation({ yaw, pitch }: Angle) {
  const a = Math.cos(yaw), b = Math.sin(yaw), c = Math.cos(pitch), d = Math.sin(pitch);
  return [a, 0, b, -b*d, c, a*d, -b*c, -d, a*c];
}

// Read direction from the actual camera basis. The medial tiles intentionally
// reverse depth alone, so a half-turn can show a mirrored lateral face.
export function cameraOrientation(tile: number, angle: Angle = home) {
  const m = rotation(angle);
  const side = tile % 2 ? 1 : -1;
  const depth = tile < 2 ? 1 : -1;
  const anterior = side * m[6], superior = -m[7], lateral = depth * m[8];
  const nearAxis = Math.cos(5 * Math.PI / 180);
  const facing = Math.abs(lateral) >= nearAxis ? (lateral > 0 ? "Lateral" : "Medial")
    : Math.abs(anterior) >= nearAxis ? (anterior > 0 ? "Anterior" : "Posterior")
    : Math.abs(superior) >= nearAxis ? (superior > 0 ? "Superior" : "Inferior")
    : "Oblique";
  const name = `${side > 0 ? "Right" : "Left"} ${facing}`;
  // Abbreviate the dominant directions along each screen edge. At home
  // retain the original uncluttered four-view layout.
  const turned = m[0] < 1 - 1e-8 || m[4] < 1 - 1e-8;
  const ap = (v: number) => v > 0 ? "Ant" : "Post";
  const ml = (v: number) => v > 0 ? "Lat" : "Med";
  const horizontal = (sign: number) => Math.abs(m[0]) >= Math.abs(m[2])
    ? ap(sign * side * m[0]) : ml(sign * depth * m[2]);
  const vertical = (sign: number) => m[4] >= Math.max(Math.abs(m[3]), Math.abs(m[5]))
    ? (sign > 0 ? "Sup" : "Inf")
    : Math.abs(m[3]) > Math.abs(m[5]) ? ap(-sign * side * m[3]) : ml(-sign * depth * m[5]);
  return { name, turned, left: horizontal(-1), right: horizontal(1), top: vertical(1), bottom: vertical(-1) };
}

// One depth buffer serves both rendering and picking. Only the tile under
// the pointer is redrawn on rotation. This also works with WebGL disabled.
type Frame = { image: ImageData; depth: Float32Array; scale: number; m: number[] };
type Axis = "front" | "top";
function render(mesh: Mesh, tile: number, angle: Angle, reuse?: Frame, view?: Focus, axis?: Axis): Frame {
  const { xyz, normals, light, faces } = mesh;
  const side = tile % 2 ? 1 : -1;
  const depthSign = tile < 2 ? side : -side;
  const m = rotation(angle);
  const vertices = new Float32Array(light.length * 4);
  let halfHeight = 64;
  for (let i = 0, j = 0, k = 0; i < light.length; i++, j += 3, k += 4) {
    // RAS millimeters to a centered camera frame (right, down, toward viewer).
    const x = side * (xyz[j+1] / 100 - anteriorCenter);
    const y = superiorCenter - xyz[j+2] / 100;
    // The bilateral cameras share the true midline. Individual tiles are
    // centered 34 units to either side of it.
    const z = depthSign * (xyz[j] / 100 - (axis ? 0 : side * 34));
    vertices[k] = m[0]*x + m[2]*z;
    vertices[k+1] = m[3]*x + m[4]*y + m[5]*z;
    vertices[k+2] = m[6]*x + m[7]*y + m[8]*z;
    halfHeight = Math.max(halfHeight, Math.abs(vertices[k+1]));

    const nx = side * normals[j+1], ny = -normals[j+2], nz = depthSign * normals[j];
    const u = (m[0]*nx + m[2]*nz) / 127;
    const v = (m[3]*nx + m[4]*ny + m[5]*nz) / 127;
    const w = (m[6]*nx + m[7]*ny + m[8]*nz) / 127;
    const key = Math.max(0, 0.78*w - 0.55*v - 0.3*u);
    vertices[k+3] = Math.min(255, (0.64 + 0.36*key) * Math.sqrt(light[i] * 255) + 5);
  }

  const scale = H * 0.475 / (axis === "top" ? 90 : axis === "front" ? 65 : halfHeight);
  const zoom = view?.zoom ?? 1;
  const left = (view?.x ?? 0) * W;
  const top = (view?.y ?? 0) * H;
  for (let k = 0; k < vertices.length; k += 4) {
    // Rasterize at pixel centers. Redraw the visible mesh at full resolution
    // instead of stretching a crop of the overview and its depth buffer.
    vertices[k] = (W/2 + scale * vertices[k] - left) * zoom - 0.5;
    vertices[k+1] = (H/2 + scale * vertices[k+1] - top) * zoom - 0.5;
  }
  const image = reuse?.image ?? new ImageData(W, H);
  const pixels = new Uint32Array(image.data.buffer).fill(0xffffffff);
  const depth = (reuse?.depth ?? new Float32Array(W * H)).fill(-Infinity);
  for (let i = 0; i < faces.length; i += 3) {
    const a = 4*faces[i], b = 4*faces[i+1], c = 4*faces[i+2];
    const ax = vertices[a], ay = vertices[a+1];
    const bx = vertices[b], by = vertices[b+1];
    const cx = vertices[c], cy = vertices[c+1];
    const det = (bx-ax)*(cy-ay) - (cx-ax)*(by-ay);
    if (tile < 2 ? det >= 0 : det <= 0) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(ax,bx,cx))), x1 = Math.min(W-1, Math.max(ax,bx,cx));
    const y0 = Math.max(0, Math.ceil(Math.min(ay,by,cy))), y1 = Math.min(H-1, Math.max(ay,by,cy));
    const du = (cy-ay)/det, dv = (ay-by)/det;
    for (let y = y0; y <= y1; y++) {
      let u = (x0-ax)*du - (y-ay)*(cx-ax)/det;
      let v = (x0-ax)*dv + (y-ay)*(bx-ax)/det;
      for (let x = x0, p = y*W+x0; x <= x1; x++, p++, u += du, v += dv) {
        const t = 1 - u - v;
        if (t < 0 || u < 0 || v < 0) continue;
        const z = t*vertices[a+2] + u*vertices[b+2] + v*vertices[c+2];
        if (z <= depth[p]) continue;
        depth[p] = z;
        pixels[p] = palette[(t*vertices[a+3] + u*vertices[b+3] + v*vertices[c+3]) | 0];
      }
    }
  }
  return { image, depth, scale, m };
}

// Invert the same orthographic projection as pick() at visible pixel centers.
// A plane tints only the surface it intersects. Far folds and the white
// background never acquire lines, even when the camera is edge-on.
function paintGuides(frame: Frame, tile: number, output: ImageData, opacity: number, view?: Focus) {
  const { depth, m, scale } = frame;
  const { data } = output;
  const zoom = view?.zoom ?? 1;
  const left = 0.5 + ((view?.x ?? 0) - 0.5) * W * zoom;
  const top = 0.5 + ((view?.y ?? 0) - 0.5) * H * zoom;
  const side = tile % 2 ? 1 : -1;
  const units = scale * zoom;
  const front = side * (anteriorGuide - anteriorCenter) * units;
  const back = side * (posteriorGuide - anteriorCenter) * units;
  const level = (superiorCenter - horizontalGuide) * units;
  for (let j = 0; j < H; j++) {
    const x0 = m[0]*left + m[3]*(j+top);
    const y0 = m[4]*(j+top) - level;
    for (let i = 0, k = j*W; i < W; i++, k++) {
      if (depth[k] === -Infinity) continue;
      const z = depth[k] * units;
      const x = x0 + m[0]*i + m[6]*z;
      let vertical = Math.min(Math.abs(x-front), Math.abs(x-back));
      let horizontal = Math.abs(y0 + m[7]*z);
      if (vertical >= 1.6 && horizontal >= 1.6) continue;
      // Near a tangent, many pixels can be close to a plane. Estimate its
      // projected slope to keep the stroke thin without spanning depth jumps.
      if ((m[6] || m[7]) && i > 0 && i < W-1 && j > 0 && j < H-1) {
        const dx = (depth[k+1] - depth[k-1]) * units / 2;
        const dy = (depth[k+W] - depth[k-W]) * units / 2;
        if (Number.isFinite(dx) && Number.isFinite(dy)) {
          vertical /= Math.min(1, Math.max(0.1, Math.hypot(m[0]+m[6]*dx, m[3]+m[6]*dy)));
          horizontal /= Math.min(1, Math.max(0.1, Math.hypot(m[7]*dx, m[4]+m[7]*dy)));
        }
      }
      const d = Math.min(vertical, horizontal);
      if (d >= 1.6) continue;
      const alpha = opacity * Math.min(1, 1.6 - d);
      const offset = k * 4;
      data[offset] += alpha * (233 - data[offset]);
      data[offset+1] += alpha * (52 - data[offset+1]);
      data[offset+2] += alpha * (65 - data[offset+2]);
    }
  }
}

export function quadrant({ x, y }: Point) {
  return (x >= 0.5 ? 1 : 0) + (y >= 0.5 ? 2 : 0);
}

// Read the exact pixel drawn under the pointer, including in the detail view.
function sample(frame: Frame, dx: number, dy: number, view?: Focus) {
  const zoom = view?.zoom ?? 1;
  const i = Math.floor((W/2 + dx * 2*W - (view?.x ?? 0)*W) * zoom);
  const j = Math.floor((H/2 + dy * 2*H - (view?.y ?? 0)*H) * zoom);
  return i < 0 || j < 0 || i >= W || j >= H ? -Infinity : frame.depth[j*W+i];
}

// Match the wider line drawing to the 3D surface without stretching the brain.
// A narrow margin stays available for annotations all the way to the tile edge.
function fit(x: number, from: number, to: number) {
  const a = Math.abs(x);
  if (a <= from) return x * to / from;
  if (a >= 0.25) return x;
  // A point just inside a quadrant must not round across the center seam.
  const margin = (a-from) * (0.25-to) / (0.25-from);
  return Math.sign(x) * Math.min(0.25 - Number.EPSILON, to + margin);
}

// Measure the actual silhouette in the home camera. Fit each column of the
// schematic library into that span, leaving room for a marker at the edges.
// This is an invertible layout adjustment, not anatomical registration.
const drawingWidth = 0.24, surfaceWidth = 0.175, drawingHeight = 0.235;
// Bounds of the reference mesh in its unrotated camera, with raster padding.
const extent = { x: 89, y: 66, z: 37 };
function surfaceHeight(base: Frame, dx: number, dy: number) {
  const x = Math.floor(W/2 + dx * 2*W);
  if (Math.abs(dx) > surfaceWidth) return drawingHeight;
  const direction = dy < 0 ? -1 : 1;
  let distance = H/2 - 1;
  while (distance > 0 && !Number.isFinite(base.depth[(H/2 + direction*distance)*W + x])) distance--;
  return Math.max(0.04, distance * 0.94 / (2*H));
}

export class Cortex {
  private readonly neutral: Frame[];
  private readonly frames: Frame[];
  private detail?: { frame: Frame; view: Focus; angle: Angle };
  private paintImage?: ImageData;
  private wireDepth?: Float32Array;
  private wires?: WireView;
  private selectedWire?: string;
  readonly angles = [home, home, home, home];

  constructor(private readonly meshes: Mesh[]) {
    this.neutral = this.angles.map((angle, tile) => render(meshes[tile % 2], tile, angle));
    this.frames = this.neutral.slice();
  }

  setWires(ctx: CanvasRenderingContext2D, wires?: WireView, selectedWire?: string) {
    if (this.wires === wires && this.selectedWire === selectedWire) return;
    this.wires = wires;
    this.selectedWire = selectedWire;
    this.frames.forEach((frame, tile) => this.paint(ctx, frame, tile, (tile % 2)*W, tile < 2 ? 0 : H));
  }

  draw(ctx: CanvasRenderingContext2D, tile: number, angle: Angle) {
    // Keep home depth immutable for placement. Reuse buffers throughout a drag.
    const previous = this.frames[tile] === this.neutral[tile] ? undefined : this.frames[tile];
    const frame = angle === home ? this.neutral[tile] : render(this.meshes[tile % 2], tile, angle, previous);
    this.frames[tile] = frame;
    this.angles[tile] = angle;
    this.paint(ctx, frame, tile, (tile % 2)*W, tile < 2 ? 0 : H);
  }

  // Drawing, dragging and visibility checks must sample the same zoomed
  // surface, including folds too small to resolve in the overview.
  private detailFor(view: Focus) {
    const angle = this.angles[view.tile];
    if (this.detail?.view !== view || this.detail.angle !== angle) {
      const frame = render(this.meshes[view.tile % 2], view.tile, angle, this.detail?.frame, view);
      this.detail = { frame, view, angle };
    }
    return this.detail.frame;
  }

  drawFocus(ctx: CanvasRenderingContext2D, view: Focus) {
    const { tile, zoom } = view;
    if (zoom === 1) return this.paint(ctx, this.frames[tile], tile, 0, 0);
    this.paint(ctx, this.detailFor(view), tile, 0, 0, view);
  }

  // Export from the cached home frames. Do not reset the live camera or
  // replace its picking buffers, even briefly.
  standardCanvas() {
    const canvas = document.createElement("canvas");
    canvas.width = 2 * W;
    canvas.height = 2 * H;
    const ctx = canvas.getContext("2d")!;
    this.neutral.forEach((frame, tile) =>
      this.paint(ctx, frame, tile, tile % 2 * W, tile < 2 ? 0 : H, undefined, true));
    return canvas;
  }

  private paint(ctx: CanvasRenderingContext2D, frame: Frame, tile: number, x: number, y: number, view?: Focus, standard = false) {
    const paths = this.wires?.paths.filter(w => w.side === tile % 2)
      .map(w => projectWire(w, p => projectXYZ(p, tile, frame, view))) ?? [];
    // Keep the mesh image pristine for repeat draws and the fixed wire slides.
    const image = this.composite(frame, this.wires, paths, view?.zoom, standard ? undefined : this.selectedWire);
    const guideOpacity = 0.58 * (this.wires?.opacity ?? 1);
    if (guideOpacity > 0) paintGuides(frame, tile, image, guideOpacity, view);
    ctx.putImageData(image, x, y);
  }

  // The SVG viewBox applies focus and zoom after the full-tile projection.
  private projectInTile(p: XYZ, tile: number, standard: boolean): Point {
    const frame = (standard ? this.neutral : this.frames)[tile];
    const { x, y } = projectXYZ(p, tile, frame);
    return { x: (tile % 2 + x/W)/2, y: ((tile >> 1) + y/H)/2 };
  }

  // An entry can still be projected when its target and wire are hidden.
  projectOtherView(point: Point, standard: boolean) {
    const p = this.locate(point);
    return p ? this.projectInTile(p, quadrant(point) ^ 2, standard) : undefined;
  }

  projectLead(wire: Wire, standard: boolean) {
    return [wire.side, wire.side + 2].map(tile => ({
      tile, entry: this.projectInTile(wire.entry, tile, standard),
      target: this.projectInTile(wire.target, tile, standard),
      copyEntry: tile !== wire.entryTile, copyTarget: tile !== wire.targetTile,
    }));
  }

  private composite(frame: Frame, view: WireView | undefined, paths: WireView["paths"], zoom = 1, selectedWire?: string) {
    this.paintImage ??= new ImageData(W, H);
    if (!view) {
      this.paintImage.data.set(frame.image.data);
      return this.paintImage;
    }
    this.wireDepth ??= new Float32Array(W*H);
    return compositeWires(frame, paths, view.opacity, frame.scale * zoom, this.paintImage, this.wireDepth, selectedWire);
  }

  // A rotated pick can lie behind the nearest fold in the original view.
  // Bound it between both opposing depth buffers, allowing two pixels and
  // a quarter mesh unit for sampling near silhouettes and steep folds.
  private withinEnvelope(q: number, dx: number, dy: number, depth: number) {
    const front = this.neutral[q].depth, back = this.neutral[q ^ 2].depth;
    const x = Math.floor(W/2 + dx * 2*W), y = Math.floor(H/2 + dy * 2*H);
    let near = -Infinity, far = -Infinity;
    for (let j = Math.max(0, y - 2); j <= Math.min(H - 1, y + 2); j++) {
      for (let i = Math.max(0, x - 2); i <= Math.min(W - 1, x + 2); i++) {
        const index = j*W + i;
        near = Math.max(near, front[index]);
        far = Math.max(far, back[index]);
      }
    }
    return depth <= near + 0.25 && -depth <= far + 0.25;
  }

  // Decode the stored annotation once in its original camera, independent
  // of current rotation, zoom and which view is being exported.
  private decode(p: Point) {
    const q = quadrant(p);
    const base = this.neutral[q];
    const cx = q % 2 ? 0.75 : 0.25, cy = q < 2 ? 0.25 : 0.75;
    const dx = fit(p.x-cx, drawingWidth, surfaceWidth);
    const dy = fit(p.y-cy, drawingHeight, surfaceHeight(base, dx, p.y-cy));
    const x = dx * 2*W/base.scale, y = dy * 2*H/base.scale;
    const z = p.depth === undefined ? sample(base, dx, dy)
      : p.depth !== null && Number.isFinite(p.depth) && this.withinEnvelope(q, dx, dy, p.depth)
        ? p.depth : null;
    return { q, cx, cy, dx, dy, x, y, z };
  }

  // Invert the drawing fit in the original tile. The stored X can round
  // across a column boundary, so resolve its column before fitting Y.
  private encode(q: number, dx: number, dy: number, depth: number | null): Point {
    const cx = q % 2 ? 0.75 : 0.25, cy = q < 2 ? 0.25 : 0.75;
    const x = cx + fit(dx, surfaceWidth, drawingWidth);
    const column = fit(x-cx, drawingWidth, surfaceWidth);
    return { x, y: cy + fit(dy, surfaceHeight(this.neutral[q], column, dy), drawingHeight), depth };
  }

  // Both medial drawings keep the lateral camera's X and Y convention.
  // Their depth alone runs in the opposite direction.
  locate = (p: Point): XYZ | null => {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
    if (!(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)) return null;
    const { q, x, y, z } = this.decode(p);
    if (z === null || !Number.isFinite(z) || Math.abs(x) > extent.x || Math.abs(y) > extent.y || Math.abs(z) > extent.z) return null;
    return { x, y, z: q < 2 ? z : -z };
  };

  // Distances are in the reference mesh's millimeters. Adjusting one end
  // must keep the same 3D axis even when the lead is viewed end-on.
  wireLength({ entry, target, targetTile: q }: Pick<Wire, "entry" | "target" | "targetTile">) {
    const x = target.x-entry.x, y = target.y-entry.y, z = target.z-entry.z;
    const value = Math.hypot(x, y, z);
    const scale = this.neutral[q].scale;
    const pointAt = (length: number) => {
      const t = value ? length/value : 0;
      return this.encode(q, (entry.x + x*t)*scale/(2*W), (entry.y + y*t)*scale/(2*H),
        (q < 2 ? 1 : -1) * (entry.z + z*t));
    };
    // Folds can create gaps along a ray. Start at its exit from the model
    // box and walk inward at subpixel intervals, preserving the full range
    // of motion after shortening a lead and reopening the plan.
    const exit = (start: number, delta: number, limit: number) =>
      delta ? value * (Math.sign(delta)*limit-start)/delta : Infinity;
    const far = Math.min(exit(entry.x, x, extent.x), exit(entry.y, y, extent.y), exit(entry.z, z, extent.z));
    let min = value, max = value;
    for (let d = 1; d < min; d++) if (this.locate(pointAt(d))) min = d;
    for (let d = Math.floor(far*8)/8; Number.isFinite(d) && d > max; d -= 0.125) {
      const t = d/value;
      if (this.withinEnvelope(q, (entry.x + x*t)*scale/(2*W), (entry.y + y*t)*scale/(2*H),
        (q < 2 ? 1 : -1)*(entry.z + z*t)) && this.locate(pointAt(d))) max = d;
    }
    const at = (length: number) => {
      const requested = Number.isNaN(length) ? value : Math.max(min, Math.min(max, length));
      const step = requested > value ? 1 : -1;
      // Skip gaps in the requested direction so keyboard steps don't
      // get stuck at the edge of a fold.
      for (let d = requested; d >= min && d <= max; d += step) {
        const p = pointAt(d);
        if (this.locate(p)) return p;
      }
      return pointAt(step > 0 ? max : min);
    };
    return { value, min, max, at };
  }

  isInterior(p: Point) {
    if (p.depth == null || !this.isOccluded(p, true)) return false;
    const { q, dx, dy, z } = this.decode(p);
    return z !== null && this.isOccluded(this.encode(q ^ 2, dx, dy, -z), true);
  }

  // The cursor is already in plan coordinates, including any zoom/pan.
  // Invert the rotation at the original target's depth in the live camera.
  dragInterior(original: Point, cursor: Point): Point | undefined {
    const q = quadrant(original);
    if (quadrant(cursor) !== q) return;
    const xyz = this.locate(original);
    if (!xyz) return;
    const p = this.unproject(cursor, projectXYZ(xyz, q, this.frames[q]).z);
    if (quadrant(p) === q && this.locate(p)) return p;
  }

  projectStandard = (p: Point): Point => {
    const { cx, cy, dx, dy } = this.decode(p);
    return { x: cx + dx, y: cy + dy };
  };

  // Compare a stored endpoint with the surface visible to this camera.
  // Use the full tile even in focus so zooming and panning cannot swap
  // the visible face. Unplaced handles must remain available for editing.
  isOccluded = (point: Point, standard = false, view?: Focus | null): boolean => {
    const tile = quadrant(point);
    const frame = standard ? this.neutral[tile] : this.frames[tile];
    if (frame === this.neutral[tile] && point.depth === undefined) return false;
    const p = this.locate(point);
    if (!p) return false;
    const { x, y, z } = projectXYZ(p, tile, frame);
    // At steep folds the closest pixel can be on a different surface.
    // Require a depth match within two pixels, as in the picking envelope.
    const ix = Math.floor(x), iy = Math.floor(y);
    for (let j = Math.max(0, iy-2); j <= Math.min(H-1, iy+2); j++) {
      for (let i = Math.max(0, ix-2); i <= Math.min(W-1, ix+2); i++) {
        if (Math.abs(frame.depth[j*W+i] - z) <= 1) return false;
      }
    }
    if (!standard && view?.tile === tile && view.zoom > 1) {
      const surface = sample(this.detailFor(view), (x-W/2)/(2*W), (y-H/2)/(2*H), view);
      if (Math.abs(surface - z) <= 1) return false;
    }
    return true;
  };

  project = (p: Point): Point => {
    const { q, cx, cy, dx, dy, x, y, z } = this.decode(p);
    const base = this.neutral[q], frame = this.frames[q];
    if (frame === base || z === null || !Number.isFinite(z) || Math.abs(z) > 37) return { x: cx + dx, y: cy + dy };
    const { m, scale } = frame;
    return {
      x: cx + (m[0]*x + m[2]*z)*scale/(2*W),
      y: cy + (m[3]*x + m[4]*y + m[5]*z)*scale/(2*H),
    };
  };

  // Render fixed camera angles offscreen without changing interactive views.
  // Front faces the subject (right on screen left). Top places anterior up.
  wireImages(view: WireView): WireImages {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d")!;
    const picture = (side: number | Axis) => {
      const axis = typeof side === "string" ? side : undefined;
      const camera = (i: number) => {
        const turn = (i ? 1 : -1) * Math.PI / 2;
        const angle = axis === "front" ? { yaw: -turn, pitch: 0 } : { yaw: turn, pitch: Math.PI / 2 };
        return render(this.meshes[i], i, angle, undefined, undefined, axis);
      };
      const frames = axis ? [camera(0), camera(1)] : this.neutral;
      const frame = frames[side === 1 ? 1 : 0];
      if (axis) {
        const pixels = new Uint32Array(frame.image.data.buffer);
        const other = new Uint32Array(frames[1].image.data.buffer);
        for (let i = 0; i < pixels.length; i++) {
          if (frames[1].depth[i] > frame.depth[i]) {
            frame.depth[i] = frames[1].depth[i];
            pixels[i] = other[i];
          }
        }
      }
      const paths = view.paths.filter(w => axis || w.side === side)
        .map(w => projectWire(w, p => projectXYZ(p, w.side, frames[w.side], undefined, axis)));
      ctx.putImageData(this.composite(frame, view, paths), 0, 0);
      drawWireEnds(ctx, paths, 9);
      return { data: canvas.toDataURL(), paths };
    };
    return { front: picture("front"), left: picture(0), right: picture(1), top: picture("top") };
  }

  // Inverse rotation is the transpose. Remember picked depth for points
  // placed on a fold that wasn't visible in the initial view.
  pick = (p: Point, view?: Focus | null): Point => {
    const q = quadrant(p);
    const frame = this.frames[q];
    const cx = q % 2 ? 0.75 : 0.25, cy = q < 2 ? 0.25 : 0.75;
    const z = view?.tile === q && view.zoom > 1
      ? sample(this.detailFor(view), p.x-cx, p.y-cy, view)
      : sample(frame, p.x-cx, p.y-cy);
    return Number.isFinite(z) ? this.unproject(p, z) : this.encode(q, p.x-cx, p.y-cy, null);
  };

  private unproject(p: Point, z: number) {
    const q = quadrant(p);
    const cx = q % 2 ? 0.75 : 0.25, cy = q < 2 ? 0.25 : 0.75;
    const { m, scale } = this.frames[q];
    const x = (p.x-cx)*2*W/scale, y = (p.y-cy)*2*H/scale;
    const base = this.neutral[q];
    return this.encode(q, (m[0]*x + m[3]*y + m[6]*z)*base.scale/(2*W),
      (m[4]*y + m[7]*z)*base.scale/(2*H), m[2]*x + m[5]*y + m[8]*z);
  }
}

function projectXYZ(p: XYZ, tile: number, frame: Frame, view?: Focus, axis?: Axis): XYZ {
  const { m, scale } = frame;
  const z = axis ? p.z + 34 : tile < 2 ? p.z : -p.z;
  const zoom = view?.zoom ?? 1;
  return {
    x: (W/2 + (m[0]*p.x + m[2]*z)*scale - (view?.x ?? 0)*W)*zoom,
    y: (H/2 + (m[3]*p.x + m[4]*p.y + m[5]*z)*scale - (view?.y ?? 0)*H)*zoom,
    z: m[6]*p.x + m[7]*p.y + m[8]*z,
  };
}

let meshes: Promise<Mesh[]> | undefined;
export async function loadCortex() {
  meshes ??= loadMeshes().catch(err => { meshes = undefined; throw err; });
  const data = await meshes;
  return () => new Cortex(data);
}
