import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { cameraOrientation, home, loadCortex, quadrant, type Angle, type Cortex } from "./cortex";
import { resolveWires } from "./depthWires";
import { fitTile, panBy, zoomAt, type Focus } from "./brainViewport";
import type { Electrode, Point } from "../types";

const identity = (p: Point) => p;

// Visibility belongs to a particular camera, never to a saved plan.
export type ProjectedElectrode = Electrode & {
  entryOccluded?: boolean;
  targetOccluded?: boolean;
  entryCopy?: Point;
  projections?: ReturnType<Cortex["projectLead"]>;
};

export const referenceOpacity = 0.68;

// Keep the original handles first, even while a drag takes a point off
// the mesh. Extra projections are read-only and never become plan records.
export function depthMarks(e: Exclude<ProjectedElectrode, { type: "grid" }>, is3D: boolean, wires: boolean, selected = false) {
  const paired = e.type === "lateral-medial";
  const entry = paired ? e.entry : e.lateralStart;
  const target = paired ? e.target : e.lateralEnd;
  const entries = [{ point: entry, reference: !!e.entryOccluded, label: true, below: paired }];
  const targets = e.showTarget === false ? [] : [{ point: target, reference: !!e.targetOccluded, label: paired, below: true }];
  const lines: { entry: Point; target: Point; opacity: number }[] = [];
  if (!is3D || !targets.length) {
    if (!is3D && !paired && targets.length) lines.push({ entry, target, opacity: 1 });
    if (is3D && e.entryCopy) entries.push({ point: e.entryCopy, reference: true, label: true, below: paired });
    return { entries, targets, lines };
  }
  for (const p of e.projections ?? []) {
    if (!wires) lines.push({ entry: p.entry, target: p.target, opacity: selected ? 1 : 0.5 });
    // Keep the name off the shaft and the X, including near end-on views.
    const dy = p.target.y - p.entry.y;
    const margin = Math.abs(p.target.x - p.entry.x) * 0.4;
    const below = Math.abs(dy) <= margin ? paired : dy < 0;
    if (p.copyEntry) entries.push({ point: p.entry, reference: true, label: p.copyTarget, below });
    else entries[0].below = below;
    if (p.copyTarget) targets.push({ point: p.target, reference: true, label: false, below: true });
    else {
      targets[0].label = p.copyEntry;
      targets[0].below = dy >= -margin;
    }
  }
  return { entries, targets, lines };
}

export function projectElectrode(
  e: Electrode, project: (p: Point) => Point, hidden: (p: Point) => boolean,
  otherView: (p: Point) => Point | undefined,
): ProjectedElectrode {
  if (e.type === "grid") return { ...e, center: project(e.center) };
  const [a, b] = e.type === "lateral-medial" ? [e.entry, e.target] : [e.lateralStart, e.lateralEnd];
  const visibility = {
    entryOccluded: hidden(a), targetOccluded: e.showTarget !== false && hidden(b),
    entryCopy: e.showTarget === false ? otherView(a) : undefined,
  };
  return e.type === "lateral-medial"
    ? { ...e, ...visibility, entry: project(a), target: project(b) }
    : { ...e, ...visibility, lateralStart: project(a), lateralEnd: project(b) };
}

type Orbit = { tile: number; x: number; y: number; start: Angle; pointer: number; moved: boolean; pan: Focus | null };

export function useCortex(enabled: boolean, electrodes: Electrode[], opacity: number | null, selectedId: string | null = null) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const detail = useRef<HTMLCanvasElement>(null);
  const detailWrap = useRef<HTMLDivElement>(null);
  const orbit = useRef<Orbit | null>(null);
  const lastClick = useRef<{ x: number; y: number; time: number; opened: boolean } | null>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [surface, setSurface] = useState<Cortex | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [revision, redrawMarkers] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let canceled = false;
    setError(false);
    loadCortex().then(create => {
      if (canceled || !canvas.current) return;
      const ctx = canvas.current.getContext("2d")!;
      const brain = create();
      brain.angles.forEach((angle, i) => brain.draw(ctx, i, angle));
      setSurface(brain);
    }).catch(() => {
      if (!canceled) setError(true);
    });
    return () => {
      canceled = true;
      orbit.current = null;
      lastClick.current = null;
      setFocus(null);
      setSurface(null);
    };
  }, [enabled, attempt]);

  const brain = enabled ? surface : null;
  const view = brain ? focus : null;
  const leads = useMemo(() => {
    if (!brain) return;
    const resolved = resolveWires(electrodes, opacity ?? 1, brain.locate);
    return { resolved, byId: new Map(resolved.paths.map(p => [p.id, p])) };
  }, [brain, electrodes, opacity]);
  const wires = opacity === null ? undefined : leads?.resolved;
  const selectedWire = wires && selectedId && leads?.byId.has(selectedId) ? selectedId : undefined;
  useLayoutEffect(() => {
    if (brain && canvas.current) brain.setWires(canvas.current.getContext("2d")!, wires, selectedWire);
    if (brain && view && detail.current) brain.drawFocus(detail.current.getContext("2d")!, view);
  }, [brain, view, revision, wires, selectedWire]);

  // Only a focused view owns the wheel. A native, non-passive listener keeps
  // Safari from also scrolling the planner during a trackpad gesture.
  const focused = !!view;
  useLayoutEffect(() => {
    const el = detailWrap.current;
    if (!focused || !el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.metaKey || e.deltaY === 0) return;
      e.preventDefault();
      if (orbit.current || e.buttons) return;
      const rect = el.getBoundingClientRect();
      const anchor = { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1;
      const factor = Math.exp(-Math.max(-0.65, Math.min(0.65, e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0025))));
      setFocus(f => f && zoomAt(f, factor, anchor));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [focused]);

  function rotate(tile: number, angle: Angle) {
    if (!brain || !canvas.current) return;
    brain.draw(canvas.current.getContext("2d")!, tile, angle);
    redrawMarkers(n => n + 1);
  }
  function reset() {
    if (!view) return;
    setFocus(fitTile(view.tile));
    rotate(view.tile, home);
  }
  function close() {
    lastClick.current = null;
    orbit.current = null;
    setFocus(null);
  }
  function start(e: PointerEvent<SVGSVGElement>, point: Point) {
    if (!brain || !e.isPrimary || e.button !== 0) return;
    e.preventDefault();
    const tile = view?.tile ?? quadrant(point);
    orbit.current = {
      tile, x: e.clientX, y: e.clientY, start: brain.angles[tile], pointer: e.pointerId,
      moved: false, pan: e.shiftKey ? view : null,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.style.cursor = "grabbing";
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const drag = orbit.current;
    if (!drag || drag.pointer !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    const { width, height } = e.currentTarget.getBoundingClientRect();
    if (drag.pan) return setFocus(panBy(drag.pan, dx / width, dy / height));
    const speed = Math.PI / (width * (view?.zoom ?? 0.5));
    rotate(drag.tile, {
      yaw: drag.start.yaw + dx*speed,
      pitch: Math.max(-Math.PI/2, Math.min(Math.PI/2, drag.start.pitch + dy*speed)),
    });
  }
  function stop(e: PointerEvent<SVGSVGElement>) {
    const drag = orbit.current;
    if (!drag || drag.pointer !== e.pointerId) return;
    orbit.current = null;
    e.currentTarget.style.cursor = "grab";
    const last = lastClick.current;
    lastClick.current = null;
    if (drag.moved || drag.pan || e.type !== "pointerup") return;
    // Opening a tile replaces the SVG under the pointer. Recognize the second
    // click across that change so double-click still resets from the overview.
    if (last && e.timeStamp - last.time < 400 && Math.hypot(last.x-e.clientX, last.y-e.clientY) < 5) {
      rotate(drag.tile, home);
      setFocus(last.opened ? null : fitTile(drag.tile));
      return;
    }
    lastClick.current = { x: e.clientX, y: e.clientY, time: e.timeStamp, opened: !view };
    if (!view) setFocus(fitTile(drag.tile));
  }
  return {
    canvas, detail, detailWrap, view, brain, ready: !!brain, error, retry: () => setAttempt(n => n + 1),
    cameras: brain?.angles.map((angle, tile) => cameraOrientation(tile, angle)),
    wires,
    wireExport: brain && wires ? {
      view: wires,
      images: (paths: typeof wires.paths) => brain.wireImages({ ...wires, paths }),
    } : undefined,
    start, move, stop, reset, close,
    zoom: (factor: number) => setFocus(f => f && zoomAt(f, factor, { x: 0.5, y: 0.5 })),
    project: brain?.project ?? identity,
    projectOtherView: (point: Point, standard: boolean) => brain?.projectOtherView(point, standard),
    projectLead: (id: string, standard: boolean) => {
      const lead = leads?.byId.get(id);
      return lead && brain?.projectLead(lead, standard);
    },
    isOccluded: (point: Point, standard = false) => !wires && !!brain?.isOccluded(point, standard, view),
    projectStandard: brain?.projectStandard ?? identity,
    standardCanvas: () => brain?.standardCanvas(),
    pick: (p: Point) => brain ? brain.pick(p, view) : p,
  };
}
