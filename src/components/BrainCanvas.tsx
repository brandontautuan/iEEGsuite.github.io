import { forwardRef, useCallback, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "../store/useStore";
import "../styles/brain.css";
import type { Electrode, FreehandSketch, GridElectrode, Point, TextAnnotation } from "../types";
import { REF_W } from "../lib/constants";
import { figureImageUrl } from "../lib/figures";
import { useCanvasHeight } from "../lib/useFigure";
import { cameraOrientation, W, H, type Cortex } from "../lib/cortex";
import type { WireExport } from "../lib/depthWires";
import { captureBrain, captureFlatFigure, type CapturedView } from "../lib/export/capture";
import { constrainPoint, MAX_ZOOM, toPlan, viewport, type Focus } from "../lib/brainViewport";
import { depthMarks, projectElectrode, referenceOpacity, useCortex, type ProjectedElectrode } from "../lib/useCortex";
import { darkenHex } from "../lib/color";
import { depthLabels, separateDepthMarks } from "../lib/depthLabels";
import { centroid, clampTranslation } from "../lib/geometry";
import {
  contactRadiusPx,
  cornersToPolygon,
  gridContacts,
  gridCorners,
  gridSizePx,
  localToPixels,
  resizeFromCorner,
  rotationFromPointer,
  rotationHandlePx,
  toPixels,
  type PixelPoint,
} from "../lib/grid";

type DragTarget =
  | { kind: "point"; electrodeId: string; field: "entry" | "target" | "lateralStart" | "lateralEnd"; interior?: Point; offset?: Point }
  /** Body drag: `grab` is the pointer's offset from the array center, in REF pixels. */
  | { kind: "grid-move"; electrodeId: string; grab: PixelPoint }
  | { kind: "grid-resize"; electrodeId: string; corner: number }
  | { kind: "grid-rotate"; electrodeId: string }
  | { kind: "text-move"; textId: string; grab: PixelPoint };

type SketchDrag = { sketchId: string; startX: number; startY: number; originalPoints: Point[] };

const MIN_POINT_SPACING = 5; // svg units, thins freehand path points

export interface BrainView {
  capture: (current: boolean, pixelRatio: number) => Promise<CapturedView>;
  finishDrag: () => void;
  leaveFocus: () => boolean;
  nudge: (p: Point, dx: number, dy: number) => Point;
  snapshot: () => {
    background?: string;
    wireExport?: WireExport;
    electrodes: ProjectedElectrode[];
    sketches: FreehandSketch[];
    texts: TextAnnotation[];
  };
}

type CanvasProps = { opacity: number | null; exportCurrent: boolean; onReadyChange: (brain: Cortex | null) => void };
const BrainCanvas = forwardRef<BrainView, CanvasProps>(function BrainCanvas({ opacity, exportCurrent, onReadyChange }, ref) {
  const electrodes = useStore((s) => s.electrodes);
  const sketches = useStore((s) => s.sketches);
  const texts = useStore((s) => s.texts);
  const selectedId = useStore((s) => s.selectedId);
  const hoveredId = useStore((s) => s.hoveredId);
  const setSelected = useStore((s) => s.setSelected);
  const setHovered = useStore((s) => s.setHovered);
  const updateElectrode = useStore((s) => s.updateElectrode);
  const beginHistoryBatch = useStore((s) => s.beginHistoryBatch);
  const endHistoryBatch = useStore((s) => s.endHistoryBatch);
  const showNames = useStore((s) => s.showNames);
  const drawMode = useStore((s) => s.drawMode);
  const addSketch = useStore((s) => s.addSketch);
  const selectedSketchId = useStore((s) => s.selectedSketchId);
  const setSelectedSketchId = useStore((s) => s.setSelectedSketchId);
  const updateSketch = useStore((s) => s.updateSketch);
  const sketchDraftColor = useStore((s) => s.sketchDraftColor);
  const textMode = useStore((s) => s.textMode);
  const setTextMode = useStore((s) => s.setTextMode);
  const addText = useStore((s) => s.addText);
  const updateText = useStore((s) => s.updateText);
  const selectedTextId = useStore((s) => s.selectedTextId);
  const setSelectedTextId = useStore((s) => s.setSelectedTextId);
  const figure = useStore((s) => s.figure);
  // Canvas is REF_W wide for every figure; its height follows the active figure's aspect ratio.
  const REF_H = useCanvasHeight();
  const viewportRef = useRef<HTMLDivElement>(null);
  const [canvasWidth, setCanvasWidth] = useState(980);
  useLayoutEffect(() => {
    const container = viewportRef.current!;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setCanvasWidth(entry.contentRect.width);
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);
  const cortex = useCortex(figure === "3d", electrodes, opacity, selectedId);
  useLayoutEffect(() => onReadyChange(cortex.brain), [cortex.brain, onReadyChange]);
  const { project, pick, view, wires } = cortex;
  const cameras = cortex.cameras ?? standardCameras;
  // The SVG and editable PowerPoint shapes must use the same camera projection.
  const annotations = (standard = false) => {
    const map = standard ? cortex.projectStandard : project;
    const hidden = (p: Point) => cortex.isOccluded(p, standard);
    const otherView = (p: Point) => cortex.projectOtherView(p, standard);
    return {
      electrodes: electrodes.map(e => ({
        ...projectElectrode(e, map, hidden, otherView), projections: cortex.projectLead(e.id, standard),
      })),
      sketches: sketches.map(s => ({ ...s, points: s.points.map(map) })),
      texts: texts.map(t => ({ ...t, position: map(t.position) })),
    };
  };
  const visible = annotations();
  const separated = view ? separateDepthMarks(visible.electrodes, view, 12 / view.zoom) : undefined;
  const bounds = viewport(view);
  const inView = (p: Point) => !view || (p.x >= bounds.x && p.x < bounds.x + bounds.size &&
    p.y >= bounds.y && p.y < bounds.y + bounds.size);
  const hasReference = visible.electrodes.some(e => {
    if (e.type === "grid") return false;
    const { entries, targets } = depthMarks(e, true, !!wires);
    return [...entries, ...targets].some(m => m.reference && inView(m.point));
  });
  useImperativeHandle(ref, () => ({
    capture: async (current, pixelRatio) => {
      if (figure !== "3d") {
        return { image: await captureFlatFigure(svgRef.current!.parentElement!, pixelRatio), label: "Overview" };
      }
      const focus = current ? view : null;
      const surface = current ? (focus ? cortex.detail : cortex.canvas).current : cortex.standardCanvas();
      if (!surface) throw new Error("3D surface is not ready");
      const marks = current ? visible : annotations(true);
      return {
        image: await captureBrain(surface, overlay(focus, marks, !current), pixelRatio),
        label: focus ? `${cameras[focus.tile].name} · ${Math.round(focus.zoom * 100)}% zoom` : "All views",
      };
    },
    finishDrag: () => endDrag(),
    leaveFocus: () => {
      endDrag();
      if (!view) return false;
      cortex.close();
      return true;
    },
    nudge: (point, dx, dy) => {
      if (selectedId && cortex.isOccluded(point) &&
        electrodes.some(e => e.id === selectedId && e.type !== "grid")) return point;
      const p = project(point);
      const { x, y, size } = viewport(view);
      // An entry and its target can belong to different views. Never move
      // a hidden endpoint onto the visible surface with an arrow key.
      if (view && (p.x < x || p.x >= x + size || p.y < y || p.y >= y + size)) return point;
      const cursor = constrainPoint(view, { x: p.x + dx * size, y: p.y + dy * size });
      if (selectedId && cortex.brain?.isInterior(point)) return cortex.brain.dragInterior(point, cursor) ?? point;
      return pick(cursor);
    },
    snapshot: () => ({
      background: cortex.standardCanvas()?.toDataURL(),
      wireExport: cortex.wireExport,
      ...annotations(true),
    }),
  }));

  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<DragTarget | null>(null);
  const [currentPath, setCurrentPath] = useState<Point[] | null>(null);
  const drawingRef = useRef(false);
  const movedRef = useRef(false);
  const dragStart = useRef({ x: 0, y: 0 });
  const prevSelectedRef = useRef<string | null>(null);
  const sketchDragRef = useRef<SketchDrag | null>(null);
  const sketchMovedRef = useRef(false);
  const prevSelectedSketchRef = useRef<string | null>(null);
  const textMovedRef = useRef(false);
  const prevSelectedTextRef = useRef<string | null>(null);

  // Either placement mode swallows canvas clicks, so existing items aren't grabbed by mistake.
  const placementMode = drawMode || textMode;

  const clientToNormalized = useCallback((clientX: number, clientY: number): Point => {
    const rect = svgRef.current!.getBoundingClientRect();
    return toPlan(view, { x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height });
  }, [view]);

  /** Pointer position in REF pixel space -- the SVG viewBox coordinate system. */
  const clientToPixels = useCallback(
    (clientX: number, clientY: number): PixelPoint => {
      const n = clientToNormalized(clientX, clientY);
      return { x: n.x * REF_W, y: n.y * REF_H };
    },
    [clientToNormalized, REF_H]
  );

  const onMarkerPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const target = dragRef.current;
      if (!target) return;
      if (!movedRef.current && Math.hypot(e.clientX - dragStart.current.x, e.clientY - dragStart.current.y) < 3) return;
      movedRef.current = true;

      if (target.kind === "point") {
        let cursor = clientToNormalized(e.clientX, e.clientY);
        if (target.offset) cursor = constrainPoint(view, { x: cursor.x - target.offset.x, y: cursor.y - target.offset.y });
        const point = target.interior ? cortex.brain?.dragInterior(target.interior, cursor) : pick(cursor);
        if (!point) return;
        updateElectrode(target.electrodeId, { [target.field]: point } as unknown as Partial<Electrode>);
        return;
      }

      if (target.kind === "text-move") {
        const p = clientToPixels(e.clientX, e.clientY);
        textMovedRef.current = true;
        updateText(target.textId, {
          position: pick(constrainPoint(view, {
            x: (p.x - target.grab.x) / REF_W,
            y: (p.y - target.grab.y) / REF_H,
          })),
        });
        return;
      }

      // Grid drags read the live electrode, so resize/rotate always work from current geometry.
      const stored = useStore
        .getState()
        .electrodes.find((el) => el.id === target.electrodeId && el.type === "grid") as GridElectrode | undefined;
      if (!stored) return;
      const grid = { ...stored, center: project(stored.center) };
      const p = clientToPixels(e.clientX, e.clientY);

      if (target.kind === "grid-move") {
        updateElectrode(grid.id, {
          center: pick(constrainPoint(view, {
            x: (p.x - target.grab.x) / REF_W,
            y: (p.y - target.grab.y) / REF_H,
          })),
        } as Partial<Electrode>);
        return;
      }

      if (target.kind === "grid-resize") {
        // Shift keeps the array's current aspect ratio while resizing.
        const size = resizeFromCorner(grid, target.corner, p, REF_H, e.shiftKey);
        updateElectrode(grid.id, { ...size, center: pick(constrainPoint(view, size.center)) });
        return;
      }

      // grid-rotate: Shift snaps to 15-degree increments.
      updateElectrode(grid.id, { rotation: rotationFromPointer(grid, p, REF_H, e.shiftKey) } as Partial<Electrode>);
    },
    [clientToNormalized, clientToPixels, updateElectrode, updateText, REF_H, pick, project, view, cortex.brain]
  );

  const startDrag = (e: React.PointerEvent, target: DragTarget) => {
    if (placementMode || !e.isPrimary || e.button !== 0) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    movedRef.current = false;
    dragStart.current = { x: e.clientX, y: e.clientY };
    // A shortened tip lives inside the brain. Keep its depth during a free
    // drag instead of snapping it back to the first visible surface.
    if (target.kind === "point" && wires && (target.field === "target" || target.field === "lateralEnd")) {
      const electrode = electrodes.find(e => e.id === target.electrodeId);
      if (electrode && electrode.type !== "grid") {
        const tip = electrode.type === "lateral-medial" ? electrode.target : electrode.lateralEnd;
        if (cortex.brain?.isInterior(tip)) target.interior = tip;
      }
    }
    dragRef.current = target;
    beginHistoryBatch();
    if (target.kind === "text-move") {
      textMovedRef.current = false;
      prevSelectedTextRef.current = selectedTextId;
      setSelectedTextId(target.textId);
    } else {
      prevSelectedRef.current = selectedId;
      setSelected(target.electrodeId);
    }
  };

  /** Dragging anywhere on the array body (or on a contact) moves the whole array. */
  const startGridBodyDrag = (e: React.PointerEvent, grid: GridElectrode) => {
    const p = clientToPixels(e.clientX, e.clientY);
    const c = toPixels(grid.center, REF_H);
    startDrag(e, { kind: "grid-move", electrodeId: grid.id, grab: { x: p.x - c.x, y: p.y - c.y } });
  };

  const startTextDrag = (e: React.PointerEvent, text: TextAnnotation) => {
    const p = clientToPixels(e.clientX, e.clientY);
    const anchor = toPixels(text.position, REF_H);
    startDrag(e, { kind: "text-move", textId: text.id, grab: { x: p.x - anchor.x, y: p.y - anchor.y } });
  };

  const handleTextClick = (textId: string) => {
    if (placementMode) return;
    if (!textMovedRef.current && prevSelectedTextRef.current === textId) {
      setSelectedTextId(null);
    }
    textMovedRef.current = false;
  };

  const handleTextEdit = (text: TextAnnotation) => {
    if (placementMode) return;
    const next = window.prompt("Edit text", text.content);
    if (next !== null && next.trim()) updateText(text.id, { content: next.trim() });
  };

  const handleElectrodeClick = (electrodeId: string) => {
    // A plain click (no drag movement) on an already-selected electrode toggles it off.
    if (!movedRef.current && prevSelectedRef.current === electrodeId) {
      setSelected(null);
    }
    movedRef.current = false;
  };

  const startSketchDrag = (e: React.PointerEvent, sketch: FreehandSketch) => {
    if (placementMode || !e.isPrimary || e.button !== 0) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    const point = clientToNormalized(e.clientX, e.clientY);
    sketchMovedRef.current = false;
    prevSelectedSketchRef.current = selectedSketchId;
    sketchDragRef.current = {
      sketchId: sketch.id,
      startX: point.x,
      startY: point.y,
      originalPoints: sketch.points,
    };
    beginHistoryBatch();
    setSelectedSketchId(sketch.id);
  };

  const onSketchPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const drag = sketchDragRef.current;
      if (!drag) return;
      const point = clientToNormalized(e.clientX, e.clientY);
      const rawDx = point.x - drag.startX;
      const rawDy = point.y - drag.startY;
      if (Math.abs(rawDx) > 0.001 || Math.abs(rawDy) > 0.001) sketchMovedRef.current = true;
      const { x: dx, y: dy } = clampTranslation(drag.originalPoints, rawDx, rawDy);
      const newPoints = drag.originalPoints.map((p) => pick({ x: p.x + dx, y: p.y + dy }));
      updateSketch(drag.sketchId, { points: newPoints });
    },
    [clientToNormalized, updateSketch, pick]
  );

  const handleSketchClick = (sketchId: string) => {
    if (placementMode) return;
    if (!sketchMovedRef.current && prevSelectedSketchRef.current === sketchId) {
      setSelectedSketchId(null);
    }
    sketchMovedRef.current = false;
  };

  const endDrag = useCallback(() => {
    if (!dragRef.current && !sketchDragRef.current) return;
    dragRef.current = null;
    sketchDragRef.current = null;
    endHistoryBatch();
  }, [endHistoryBatch]);

  // Removing the focused SVG can drop pointer capture before pointerup.
  // Never leave an open history batch blocking the next plan edit.
  useLayoutEffect(() => {
    window.addEventListener("blur", endDrag);
    return () => {
      window.removeEventListener("blur", endDrag);
      endDrag();
    };
  }, [endDrag, view?.tile]);

  const onSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!e.isPrimary || e.button !== 0) return;
    if (textMode) {
      // One click places one label; re-arm from the toolbar to place another.
      addText(pick(clientToNormalized(e.clientX, e.clientY)));
      setTextMode(false);
      return;
    }
    if (!drawMode) return cortex.start(e, clientToNormalized(e.clientX, e.clientY));
    (e.target as Element).setPointerCapture(e.pointerId);
    const point = clientToNormalized(e.clientX, e.clientY);
    drawingRef.current = true;
    setCurrentPath([point]);
    setSelectedSketchId(null);
  };

  const onSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!e.isPrimary) return;
    if (dragRef.current) return onMarkerPointerMove(e);
    if (sketchDragRef.current) return onSketchPointerMove(e);
    if (!drawingRef.current) return cortex.move(e);
    const point = clientToNormalized(e.clientX, e.clientY);
    setCurrentPath((prev) => {
      if (!prev) return [point];
      const last = prev[prev.length - 1];
      const dx = (last.x - point.x) * REF_W;
      const dy = (last.y - point.y) * REF_H;
      if (Math.sqrt(dx * dx + dy * dy) < MIN_POINT_SPACING) return prev;
      return [...prev, point];
    });
  };

  const onSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!e.isPrimary) return;
    cortex.stop(e);
    endDrag();
    if (drawMode && drawingRef.current) {
      drawingRef.current = false;
      if (currentPath && currentPath.length >= 3) addSketch(currentPath.map(pick));
      setCurrentPath(null);
    }
  };

  const overlay = (focus: Focus | null, exportMarks?: typeof visible, standard = false) => {
    const orientations = standard ? standardCameras : cameras;
    const marks = exportMarks ?? visible;
    const { x, y, size } = viewport(focus);
    const zoom = focus?.zoom ?? 1;
    const is3D = figure === "3d";
    const activeLead = !standard && is3D && marks.electrodes.some(e => e.id === selectedId && e.projections?.length);
    const selection = !exportMarks || activeLead ? selectedId : null;
    // Counteract SVG scaling on narrow screens and while resizing the sidebar.
    // Fixed exports use a constant size independent of the browser window.
    const nameSize = standard ? 21 : Math.max((focus ? 17 : 21) / zoom,
      (focus ? 14 : 12) * REF_W * size / canvasWidth);
    const markerRadius = (focus ? 12 : 15) / zoom;
    const positions = focus ? separated : undefined;
    const labels = showNames && is3D ? depthLabels(marks.electrodes, nameSize, markerRadius, focus, positions) : undefined;
    return (
      <svg
        ref={!exportMarks && focus === view ? svgRef : undefined}
        viewBox={`${x * REF_W} ${y * REF_H} ${size * REF_W} ${size * REF_H}`}
        preserveAspectRatio="none"
        width="100%"
        height="100%"
        onPointerDown={onSvgPointerDown}
        onPointerMove={onSvgPointerMove}
        onPointerUp={onSvgPointerUp}
        onPointerCancel={onSvgPointerUp}
        onPointerLeave={onSvgPointerUp}
        onLostPointerCapture={onSvgPointerUp}
        style={{
          position: "relative",
          display: "block",
          background: cortex.ready ? "transparent" : "#fff",
          borderRadius: exportMarks ? 0 : 14,
          boxShadow: exportMarks ? "none" : "inset 0 0 0 1px var(--line)",
          cursor: placementMode ? "crosshair" : cortex.ready ? "grab" : "default",
          touchAction: cortex.ready ? "none" : undefined,
        }}
      >
        {!cortex.ready && <image href={figureImageUrl(figure)} x={0} y={0} width={REF_W} height={REF_H} />}

        {orientations.map((camera, tile) => {
          if (focus && tile !== focus.tile) return null;
          const bounds = focus ? viewport(focus) : viewport({ tile, zoom: 1, x: 0, y: 0 });
          return <ViewLabels key={tile} camera={camera} bounds={bounds} height={REF_H}
            showName={!focus || !!exportMarks} alignRight={!focus && tile % 2 === 1} />;
        })}

        {exportMarks && wires?.paths.some(p => p.contactCount && (!focus || p.side === focus.tile % 2)) && (
          <text x={(x + size*0.018)*REF_W} y={(y + size*0.98)*REF_H}
            fill="#566d7d" fontSize={size*22} fontWeight={600} stroke="white"
            strokeWidth={size*5} paintOrder="stroke">Schematic contact spacing</text>
        )}

        {/* freehand sketches (semi-transparent regions), drawn above the template, below markers */}
        <g style={{ pointerEvents: placementMode ? "none" : "auto" }}>
          {marks.sketches.map((sk) => (
            <SketchShape
              key={sk.id}
              sketch={sk}
              labelSize={is3D ? nameSize * 0.9 : 15}
              isSelected={!exportMarks && sk.id === selectedSketchId}
              onPointerDown={(e) => startSketchDrag(e, sk)}
              onClick={() => handleSketchClick(sk.id)}
            />
          ))}
        </g>
        {!exportMarks && currentPath && currentPath.length > 1 && (
          <polyline
            points={currentPath.map((p) => `${p.x * REF_W},${p.y * REF_H}`).join(" ")}
            fill="none"
            stroke={sketchDraftColor}
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        <g style={{ pointerEvents: placementMode ? "none" : "auto" }}>
          {marks.electrodes.map((e) => (
            <ElectrodeMarks
              key={e.id}
              electrode={e}
              zoom={zoom}
              is3D={is3D}
              wires={!!wires}
              positions={positions}
              focused={!!focus}
              labels={labels}
              nameSize={nameSize}
              muted={activeLead && e.id !== selectedId && !!e.projections?.length}
              isSelected={e.id === selection}
              isHighlighted={e.id === selection || (!exportMarks && e.id === hoveredId)}
              showNames={showNames}
              onSelect={() => handleElectrodeClick(e.id)}
              onHover={(v) => setHovered(v ? e.id : null)}
              onStartDrag={startDrag}
              onStartGridBodyDrag={startGridBodyDrag}
            />
          ))}
        </g>

        {/* text annotations sit on top so they stay readable and easy to grab */}
        <g style={{ pointerEvents: placementMode ? "none" : "auto" }}>
          {marks.texts.map((t) => (
            <TextMark
              key={t.id}
              text={t}
              isSelected={!exportMarks && t.id === selectedTextId}
              onPointerDown={(e) => startTextDrag(e, t)}
              onClick={() => handleTextClick(t.id)}
              onDoubleClick={() => handleTextEdit(t)}
            />
          ))}
        </g>
      </svg>
    );
  };

  return (
    <>
      {figure === "3d" && !cortex.ready && (
        <div className="brain-status" role="status">
          {cortex.error ? <>
            <span>3D unavailable. Showing a 2D preview. Retry or switch to New to export.</span>
            <button className="btn btn-sm" onClick={cortex.retry}>Retry 3D</button>
          </> : "Loading 3D brain…"}
        </div>
      )}
      <div ref={viewportRef} className="brain-viewport" style={{ aspectRatio: `${REF_W} / ${REF_H}` }}>
        <div className="brain-layer" data-overview aria-hidden={view ? true : undefined}
          style={{ pointerEvents: figure === "3d" && !cortex.ready ? "none" : undefined }}>
          {figure === "3d" && (
            <canvas ref={cortex.canvas} width={W * 2} height={H * 2} aria-label="3D cortical reference template" />
          )}
          {overlay(null)}
        </div>
        {view && (
          <div className="brain-layer" ref={cortex.detailWrap}>
            <canvas ref={cortex.detail} width={W} height={H} aria-label={cameras[view.tile].name} />
            {overlay(view)}
            <div className="brain-controls">
              <div>
                <button title="Back to all views (Esc)" onClick={cortex.close}>← All views</button>
                <strong>{cameras[view.tile].name}</strong>
              </div>
              <div>
                <button aria-label="Zoom out" disabled={view.zoom === 1} onClick={() => cortex.zoom(1 / 1.25)}>−</button>
                <span>{Math.round(view.zoom * 100)}%</span>
                <button aria-label="Zoom in" disabled={view.zoom === MAX_ZOOM} onClick={() => cortex.zoom(1.25)}>+</button>
                <button title="Reset zoom and rotation" onClick={cortex.reset}>Reset</button>
              </div>
            </div>
          </div>
        )}
      </div>
      {cortex.ready && (
        <div className="brain-hints">
          {electrodes.some(e => e.type !== "grid") && (
            <div className="brain-key">
              <span><b aria-hidden="true">●</b> Entry</span>
              <span><b className="target-key" aria-hidden="true">×</b> Target</span>
              {hasReference && <span className="reference-hint">Faded marks are read-only</span>}
              {!!separated?.size &&
                <span className="reference-hint">Separated marks point back to their projected positions</span>}
            </div>
          )}
          <span>{view ? "Scroll to zoom · Drag to rotate · Shift-drag to pan" : "Click a view to enlarge · Drag to rotate · Double-click to reset"}</span>
          <span>Reference brain · {wires?.paths.some(p => p.contactCount)
            ? "Schematic leads and contacts" : wires ? "Schematic paths" : "Approximate placements"}</span>
          {(exportCurrent || wires) && (
            <span style={{ flexBasis: "100%", color: "var(--accent)" }}>
              {exportCurrent && "PDF and PowerPoint open with this view. Standard views follow."}
              {wires && !wires.paths.length && " To see wires, add a depth electrode with a visible target."}
              {wires && wires.paths.length > 0 && !exportCurrent && "PowerPoint includes front, side and top views."}
              {wires && wires.skipped.length > 0 && ` No path for ${wires.skipped.join(", ")}. Place both ends on the same hemisphere at distinct points.`}
            </span>
          )}
        </div>
      )}
    </>
  );
});

export default BrainCanvas;

const standardCameras = [0, 1, 2, 3].map(tile => cameraOrientation(tile));

function ViewLabels({ camera, bounds, height, showName, alignRight }: {
  camera: ReturnType<typeof cameraOrientation>;
  bounds: ReturnType<typeof viewport>;
  height: number;
  showName: boolean;
  alignRight: boolean;
}) {
  // Use a tile-sized coordinate system so edge cues stay in the viewport
  // when zooming. Only the red guides are attached to the moving surface.
  const { x, y, size } = bounds;
  return (
    <g transform={`translate(${x * REF_W} ${y * height}) scale(${size})`}
      fontFamily="Inter, sans-serif" fontWeight={600} fontSize={32} fill="#566d7d"
      stroke="white" strokeWidth={7} strokeLinejoin="round" paintOrder="stroke"
      style={{ userSelect: "none", pointerEvents: "none" }}>
      {showName && <text x={REF_W * (alignRight ? 0.96 : 0.04)} y={height * 0.085}
        textAnchor={alignRight ? "end" : "start"}>{camera.name}</text>}
      {camera.turned && <>
        <text x={24} y={height / 2}>{camera.left}</text>
        <text x={REF_W - 24} y={height / 2} textAnchor="end">{camera.right}</text>
        <text x={REF_W / 2} y={42} textAnchor="middle">{camera.top}</text>
        <text x={REF_W / 2} y={height - 20} textAnchor="middle">{camera.bottom}</text>
      </>}
    </g>
  );
}

function SketchShape({
  sketch,
  labelSize,
  isSelected,
  onPointerDown,
  onClick,
}: {
  sketch: FreehandSketch;
  labelSize: number;
  isSelected: boolean;
  onPointerDown: (e: React.PointerEvent) => void;
  onClick: () => void;
}) {
  const REF_H = useCanvasHeight();
  const pts = sketch.points.map((p) => `${p.x * REF_W},${p.y * REF_H}`).join(" ");
  const c = centroid(sketch.points);
  return (
    <g onPointerDown={onPointerDown} onClick={onClick} style={{ cursor: "grab" }}>
      <polygon
        points={pts}
        fill={sketch.color}
        fillOpacity={sketch.opacity}
        stroke={isSelected ? darkenHex(sketch.color, 0.25) : sketch.color}
        strokeWidth={isSelected ? 3 : 1.5}
        strokeOpacity={0.9}
      />
      <text
        x={c.x * REF_W}
        y={c.y * REF_H}
        fontSize={labelSize}
        fontFamily="IBM Plex Mono, ui-monospace, monospace"
        fontWeight={600}
        fill={darkenHex(sketch.color, 0.35)}
        stroke="#ffffff"
        strokeWidth={labelSize * 0.23}
        paintOrder="stroke"
        textAnchor="middle"
        dominantBaseline="middle"
        style={{ userSelect: "none", pointerEvents: "none" }}
      >
        {sketch.label}
      </text>
    </g>
  );
}

function ElectrodeMarks({
  electrode,
  zoom,
  is3D,
  wires,
  positions,
  focused,
  labels,
  nameSize,
  muted,
  isSelected,
  isHighlighted,
  showNames,
  onSelect,
  onHover,
  onStartDrag,
  onStartGridBodyDrag,
}: {
  electrode: ProjectedElectrode;
  zoom: number;
  is3D: boolean;
  wires: boolean;
  positions?: Map<Point, Point>;
  focused: boolean;
  labels?: ReturnType<typeof depthLabels>;
  nameSize: number;
  muted: boolean;
  isSelected: boolean;
  isHighlighted: boolean;
  showNames: boolean;
  onSelect: () => void;
  onHover: (v: boolean) => void;
  onStartDrag: (e: React.PointerEvent, target: DragTarget) => void;
  onStartGridBodyDrag: (e: React.PointerEvent, grid: GridElectrode) => void;
}) {
  const opacity = isHighlighted ? 1 : muted ? 0.75 : is3D ? 0.95 : 0.85;
  const strokeW = (isSelected ? 3 : isHighlighted ? 2.2 : 1.5) / zoom;
  const color = isHighlighted ? darkenHex(electrode.color, 0.22) : electrode.color;
  const dotR = (focused ? 7 : isHighlighted ? 13 : 9) / zoom;
  const xR = (focused ? 6 : isHighlighted ? 12 : 8) / zoom;

  if (electrode.type === "grid") {
    return (
      <g opacity={opacity} onMouseEnter={() => onHover(true)} onMouseLeave={() => onHover(false)} onClick={onSelect}>
        <GridArray
          grid={electrode}
          color={color}
          isSelected={isSelected}
          strokeW={strokeW}
          showNames={showNames}
          onStartBodyDrag={(e) => onStartGridBodyDrag(e, electrode)}
          onStartResize={(e, corner) => onStartDrag(e, { kind: "grid-resize", electrodeId: electrode.id, corner })}
          onStartRotate={(e) => onStartDrag(e, { kind: "grid-rotate", electrodeId: electrode.id })}
        />
      </g>
    );
  }

  const paired = electrode.type === "lateral-medial";
  const { entries, targets, lines } = depthMarks(electrode, is3D, wires, isSelected);
  const display = (p: Point) => positions?.get(p) ?? p;
  const offset = (p: Point) => positions?.has(p) ? { x: display(p).x - p.x, y: display(p).y - p.y } : undefined;

  return (
    <g data-electrode={electrode.id} opacity={is3D ? 1 : opacity} onMouseEnter={() => onHover(true)} onMouseLeave={() => onHover(false)} onClick={onSelect}>
      <g opacity={is3D ? opacity : 1}>
        {lines.map(({ entry, target, opacity }, i) => (
          <TrajectoryLine key={i} a={entry} b={target} color={color} strokeW={is3D ? strokeW + (isSelected ? 2 : 0.9) / zoom : strokeW} opacity={opacity} zoom={zoom} />
        ))}
        {[...entries, ...targets].map(({ point }, i) => positions?.has(point) &&
          <MarkerConnector key={i} anchor={point} display={display(point)} color={color} zoom={zoom} />)}
        {entries.map(({ point, reference }, i) => (
          <EntryDot
            key={i}
            point={display(point)}
            color={color}
            strokeW={strokeW}
            r={dotR}
            onPointerDown={reference ? undefined : (e) => onStartDrag(e, { kind: "point", electrodeId: electrode.id, field: paired ? "entry" : "lateralStart", offset: offset(point) })}
          />
        ))}
        {targets.map(({ point, reference }, i) => (
          <TargetX
            key={i}
            point={display(point)}
            zoom={zoom}
            color={color}
            strokeW={strokeW}
            r={xR}
            onPointerDown={reference ? undefined : (e) => onStartDrag(e, { kind: "point", electrodeId: electrode.id, field: paired ? "target" : "lateralEnd", offset: offset(point) })}
          />
        ))}
      </g>
      {showNames && [...entries, ...targets].map(({ point, label, below }, i) => {
        const position = labels?.get(point);
        if ((!label && !positions?.has(point)) || (labels && !position)) return null;
        const r = i < entries.length ? dotR : xR;
        return <NameLabel key={i} point={position?.center ?? display(point)} from={display(point)} leader={position?.leader}
          text={electrode.name} color={is3D ? darkenHex(electrode.color, 0.34) : color}
          font={is3D ? nameSize : 15} dy={is3D ? nameSize * 0.34 : below ? r + 16 : -(r + 10)} />;
      })}
    </g>
  );
}

function MarkerConnector({ anchor, display, color, zoom }: { anchor: Point; display: Point; color: string; zoom: number }) {
  const height = useCanvasHeight();
  const line = { x1: anchor.x * REF_W, y1: anchor.y * height, x2: display.x * REF_W, y2: display.y * height };
  return <g data-marker-connector="" pointerEvents="none">
    <line {...line} stroke="white" strokeWidth={3.5 / zoom} />
    <line {...line} stroke={color} strokeWidth={1.6 / zoom} />
  </g>;
}

/**
 * Grid / strip array: a rotatable rectangle of contacts.
 *
 * Dragging the body (or any contact) moves the array. When selected it also shows four
 * corner handles -- drag to resize, Shift keeps the aspect ratio -- plus a rotation
 * handle above the top edge, where Shift snaps to 15-degree steps.
 */
function GridArray({
  grid,
  color,
  isSelected,
  strokeW,
  showNames,
  onStartBodyDrag,
  onStartResize,
  onStartRotate,
}: {
  grid: GridElectrode;
  color: string;
  isSelected: boolean;
  strokeW: number;
  showNames: boolean;
  onStartBodyDrag: (e: React.PointerEvent) => void;
  onStartResize: (e: React.PointerEvent, corner: number) => void;
  onStartRotate: (e: React.PointerEvent) => void;
}) {
  const REF_H = useCanvasHeight();
  const corners = gridCorners(grid, REF_H);
  const contacts = gridContacts(grid, REF_H);
  const r = contactRadiusPx(grid);
  const { h } = gridSizePx(grid);
  const handle = rotationHandlePx(grid, REF_H);
  const topMid = localToPixels(grid, 0, -h / 2, REF_H);
  const labelPos = localToPixels(grid, 0, -h / 2 - 18, REF_H);
  const handleR = 11;
  const cornerR = 9;

  return (
    <g>
      {/* faint fill so the anatomy underneath stays visible */}
      <polygon
        points={cornersToPolygon(corners)}
        fill={color}
        fillOpacity={isSelected ? 0.16 : 0.1}
        stroke={color}
        strokeWidth={strokeW + 0.8}
        strokeLinejoin="round"
        onPointerDown={onStartBodyDrag}
        style={{ cursor: "grab" }}
      />

      {contacts.map((c) => (
        <g key={c.number} onPointerDown={onStartBodyDrag} style={{ cursor: "grab" }}>
          <circle cx={c.x} cy={c.y} r={r} fill="#ffffff" stroke={color} strokeWidth={Math.max(1.2, r * 0.22)} />
          {grid.contactNumbers && r >= 7 && (
            <text
              x={c.x}
              y={c.y}
              fontSize={r * 1.05}
              fontFamily="IBM Plex Mono, ui-monospace, monospace"
              fontWeight={600}
              fill={darkenHex(color, 0.3)}
              textAnchor="middle"
              dominantBaseline="central"
              style={{ userSelect: "none", pointerEvents: "none" }}
            >
              {c.number}
            </text>
          )}
        </g>
      ))}

      {showNames && (
        <text
          x={labelPos.x}
          y={labelPos.y}
          fontSize={17}
          fontFamily="IBM Plex Mono, ui-monospace, monospace"
          fontWeight={700}
          fill={color}
          stroke="#ffffff"
          strokeWidth={3.5}
          paintOrder="stroke"
          textAnchor="middle"
          style={{ userSelect: "none", pointerEvents: "none" }}
        >
          {grid.name}
        </text>
      )}

      {isSelected && (
        <>
          <line
            x1={topMid.x}
            y1={topMid.y}
            x2={handle.x}
            y2={handle.y}
            stroke={color}
            strokeWidth={2}
            strokeDasharray="4 3"
            style={{ pointerEvents: "none" }}
          />
          <circle
            cx={handle.x}
            cy={handle.y}
            r={handleR}
            fill="#ffffff"
            stroke={color}
            strokeWidth={3}
            onPointerDown={onStartRotate}
            style={{ cursor: "grab" }}
          >
            <title>Drag to rotate (hold Shift to snap to 15 degrees)</title>
          </circle>
          {corners.map((p, i) => (
            <rect
              key={i}
              x={p.x - cornerR}
              y={p.y - cornerR}
              width={cornerR * 2}
              height={cornerR * 2}
              fill="#ffffff"
              stroke={color}
              strokeWidth={3}
              rx={2}
              onPointerDown={(e) => onStartResize(e, i)}
              style={{ cursor: i % 2 === 0 ? "nwse-resize" : "nesw-resize" }}
            >
              <title>Drag to resize (hold Shift to keep the aspect ratio)</title>
            </rect>
          ))}
        </>
      )}
    </g>
  );
}

/** Free-standing text label: drag to move, double-click to edit. */
function TextMark({
  text,
  isSelected,
  onPointerDown,
  onClick,
  onDoubleClick,
}: {
  text: TextAnnotation;
  isSelected: boolean;
  onPointerDown: (e: React.PointerEvent) => void;
  onClick: () => void;
  onDoubleClick: () => void;
}) {
  const REF_H = useCanvasHeight();
  const x = text.position.x * REF_W;
  const y = text.position.y * REF_H;
  const lines = text.content.split("\n");
  const lineHeight = text.fontSize * 1.2;
  // Center the whole block on the anchor point.
  const firstY = y - ((lines.length - 1) * lineHeight) / 2;
  const longest = lines.reduce((n: number, l: string) => Math.max(n, l.length), 1);
  const halfW = (longest * text.fontSize * 0.34) / 2 + 10;
  const halfH = (lines.length * lineHeight) / 2 + 6;

  return (
    <g onPointerDown={onPointerDown} onClick={onClick} onDoubleClick={onDoubleClick} style={{ cursor: "grab" }}>
      {/* invisible hit area, so thin glyphs are still easy to grab */}
      <rect x={x - halfW} y={y - halfH} width={halfW * 2} height={halfH * 2} fill="transparent" />
      {isSelected && (
        <rect
          x={x - halfW}
          y={y - halfH}
          width={halfW * 2}
          height={halfH * 2}
          fill="none"
          stroke={text.color}
          strokeOpacity={0.6}
          strokeWidth={1.5}
          strokeDasharray="6 4"
          rx={6}
          style={{ pointerEvents: "none" }}
        />
      )}
      {lines.map((line: string, i: number) => (
        <text
          key={i}
          x={x}
          y={firstY + i * lineHeight}
          fontSize={text.fontSize}
          fontFamily="Inter, sans-serif"
          fontWeight={text.bold ? 700 : 500}
          fill={text.color}
          stroke="#ffffff"
          strokeWidth={text.fontSize * 0.18}
          paintOrder="stroke"
          textAnchor="middle"
          dominantBaseline="middle"
          style={{ userSelect: "none", pointerEvents: "none" }}
        >
          {line}
        </text>
      ))}
    </g>
  );
}

function NameLabel({ point, from, leader, text, color, dy, font }: {
  point: Point; from: Point; leader?: Point; text: string; color: string; dy: number; font: number;
}) {
  const REF_H = useCanvasHeight();
  return <>
    {leader && <line x1={from.x * REF_W} y1={from.y * REF_H}
      x2={leader.x * REF_W} y2={leader.y * REF_H} stroke={color} strokeOpacity={0.6}
      strokeWidth={font * 0.07} pointerEvents="none" />}
    <text
      data-electrode-name=""
      x={point.x * REF_W}
      y={point.y * REF_H + dy}
      fontSize={font}
      fontFamily="IBM Plex Mono, ui-monospace, monospace"
      fontWeight={600}
      fill={color}
      stroke="#ffffff"
      strokeWidth={font * 0.27}
      paintOrder="stroke"
      textAnchor="middle"
      style={{ userSelect: "none", pointerEvents: "none" }}
    >
      {text}
    </text>
  </>;
}

function EntryDot({
  point,
  color,
  strokeW,
  r,
  onPointerDown,
}: {
  point: Point;
  color: string;
  strokeW: number;
  r: number;
  onPointerDown?: (e: React.PointerEvent) => void;
}) {
  const REF_H = useCanvasHeight();
  return (
    <circle
      data-entry={onPointerDown ? "handle" : "reference"}
      opacity={onPointerDown ? 1 : referenceOpacity}
      cx={point.x * REF_W}
      cy={point.y * REF_H}
      r={r}
      fill={color}
      stroke="#fff"
      strokeWidth={strokeW}
      onPointerDown={onPointerDown}
      style={onPointerDown ? { cursor: "grab" } : { pointerEvents: "none" }}
    />
  );
}

function TargetX({
  point,
  zoom,
  color,
  strokeW,
  r,
  onPointerDown,
}: {
  point: Point;
  zoom: number;
  color: string;
  strokeW: number;
  r: number;
  onPointerDown?: (e: React.PointerEvent) => void;
}) {
  const REF_H = useCanvasHeight();
  const cx = point.x * REF_W;
  const cy = point.y * REF_H;
  const armWidth = strokeW + 4.5 / zoom;
  return (
    <g data-target={onPointerDown ? "handle" : "reference"} opacity={onPointerDown ? 1 : referenceOpacity}
      onPointerDown={onPointerDown} style={onPointerDown ? { cursor: "grab" } : { pointerEvents: "none" }}>
      {onPointerDown && <circle cx={cx} cy={cy} r={r + 6 / zoom} fill="transparent" />}
      <path d={`M${cx-r},${cy-r}l${2*r},${2*r} M${cx-r},${cy+r}l${2*r},${-2*r}`}
        stroke="#fff" strokeWidth={armWidth + 3 / zoom} strokeLinecap="round" />
      <line x1={cx - r} y1={cy - r} x2={cx + r} y2={cy + r} stroke={color} strokeWidth={armWidth} strokeLinecap="round" />
      <line x1={cx - r} y1={cy + r} x2={cx + r} y2={cy - r} stroke={color} strokeWidth={armWidth} strokeLinecap="round" />
      <line x1={cx - r} y1={cy - r} x2={cx + r} y2={cy + r} stroke="#fff" strokeWidth={1.4 / zoom} strokeLinecap="round" />
      <line x1={cx - r} y1={cy + r} x2={cx + r} y2={cy - r} stroke="#fff" strokeWidth={1.4 / zoom} strokeLinecap="round" />
    </g>
  );
}

function TrajectoryLine({ a, b, color, strokeW, opacity, zoom }: { a: Point; b: Point; color: string; strokeW: number; opacity: number; zoom: number }) {
  const REF_H = useCanvasHeight();
  return (
    <line
      x1={a.x * REF_W}
      y1={a.y * REF_H}
      x2={b.x * REF_W}
      y2={b.y * REF_H}
      stroke={color}
      strokeOpacity={opacity}
      pointerEvents="none"
      strokeWidth={strokeW}
      strokeDasharray={`${6 / zoom} ${4 / zoom}`}
    />
  );
}
