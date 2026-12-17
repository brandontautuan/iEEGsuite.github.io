import type { Point } from "../types";

// x and y are the top left of the visible rectangle in one tile (0..1).
// The saved plan always uses coordinates across all four tiles.
export type Focus = { tile: number; zoom: number; x: number; y: number };
export const MAX_ZOOM = 4;
export const fitTile = (tile: number): Focus => ({ tile, zoom: 1, x: 0, y: 0 });

function bounded(tile: number, zoom: number, x: number, y: number): Focus {
  const limit = 1 - 1 / zoom;
  return { tile, zoom, x: Math.max(0, Math.min(limit, x)), y: Math.max(0, Math.min(limit, y)) };
}

// Hold the point under the cursor still, except when the viewport reaches an edge.
export function zoomAt(view: Focus, factor: number, anchor: Point) {
  const zoom = Math.max(1, Math.min(MAX_ZOOM, view.zoom * factor));
  if (zoom === view.zoom) return view;
  const change = 1 / view.zoom - 1 / zoom;
  return bounded(view.tile, zoom, view.x + anchor.x * change, view.y + anchor.y * change);
}

export function panBy(view: Focus, dx: number, dy: number) {
  return bounded(view.tile, view.zoom, view.x - dx / view.zoom, view.y - dy / view.zoom);
}

export function viewport(view: Focus | null) {
  return view
    ? { x: (view.tile % 2 + view.x) / 2, y: ((view.tile >> 1) + view.y) / 2, size: 0.5 / view.zoom }
    : { x: 0, y: 0, size: 1 };
}

export function constrainPoint(view: Focus | null, point: Point): Point {
  const { x, y, size } = viewport(view);
  // A drag past the left or upper tile must never switch sides at the 0.5 seam.
  const endX = view ? x + size - Number.EPSILON : 1;
  const endY = view ? y + size - Number.EPSILON : 1;
  return { x: Math.max(x, Math.min(endX, point.x)), y: Math.max(y, Math.min(endY, point.y)) };
}

export function toPlan(view: Focus | null, cursor: Point): Point {
  const { x, y, size } = viewport(view);
  return constrainPoint(view, { x: x + cursor.x * size, y: y + cursor.y * size });
}
