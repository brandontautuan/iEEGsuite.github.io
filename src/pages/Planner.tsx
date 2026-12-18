import { useEffect, useRef, useState } from "react";
import { useStore } from "../store/useStore";
import BrainCanvas, { type BrainView } from "../components/BrainCanvas";
import ElectrodePanel from "../components/ElectrodePanel";
import { exportWorkspacePng } from "../lib/export/png";
import { exportWorkspacePdf } from "../lib/export/pdf";
import { exportWorkspacePptx } from "../lib/export/pptx";
import { saveIeegmapFile } from "../lib/export/ieegmap";
import { REF_W } from "../lib/constants";
import { FIGURES } from "../lib/figures";
import type { Cortex } from "../lib/cortex";
import FigureSegmented from "../components/FigureSegmented";
import { useCanvasHeight } from "../lib/useFigure";
import type { FigureId } from "../types";

export default function Planner() {
  const electrodes = useStore((s) => s.electrodes);
  const patientLabel = useStore((s) => s.patientLabel);
  const autosaveFailed = useStore((s) => s.autosaveFailed);
  const planNotes = useStore((s) => s.planNotes);
  const setPatientLabel = useStore((s) => s.setPatientLabel);
  const setPlanNotes = useStore((s) => s.setPlanNotes);
  const exportPlanFile = useStore((s) => s.exportPlanFile);
  const showNames = useStore((s) => s.showNames);
  const toggleShowNames = useStore((s) => s.toggleShowNames);
  const drawMode = useStore((s) => s.drawMode);
  const setDrawMode = useStore((s) => s.setDrawMode);
  const sketchDraftColor = useStore((s) => s.sketchDraftColor);
  const sketchDraftOpacity = useStore((s) => s.sketchDraftOpacity);
  const setSketchDraft = useStore((s) => s.setSketchDraft);
  const textMode = useStore((s) => s.textMode);
  const setTextMode = useStore((s) => s.setTextMode);
  const textDraft = useStore((s) => s.textDraft);
  const setTextDraft = useStore((s) => s.setTextDraft);
  const selectedTextId = useStore((s) => s.selectedTextId);
  const setSelectedTextId = useStore((s) => s.setSelectedTextId);
  const undo = useStore((s) => s.undo);
  const redo = useStore((s) => s.redo);
  const undoCount = useStore((s) => s.undoStack.length);
  const redoCount = useStore((s) => s.redoStack.length);
  const nudgeSelection = useStore((s) => s.nudgeSelection);
  const selectedId = useStore((s) => s.selectedId);
  const selectedSketchId = useStore((s) => s.selectedSketchId);
  const setSelected = useStore((s) => s.setSelected);
  const setSelectedSketchId = useStore((s) => s.setSelectedSketchId);
  const figure = useStore((s) => s.figure);
  const REF_H = useCanvasHeight();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;

      if (e.key === "Escape") {
        if (brainRef.current?.leaveFocus()) return;
        setSelected(null);
        setSelectedSketchId(null);
        setSelectedTextId(null);
        useStore.getState().setTextMode(false);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.altKey) {
        if (e.key.toLowerCase() === "z") {
          e.preventDefault();
          brainRef.current?.finishDrag();
          if (e.shiftKey) redo(); else undo();
          return;
        }
        if (e.key.toLowerCase() === "y") {
          e.preventDefault();
          brainRef.current?.finishDrag();
          redo();
          return;
        }
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedId || selectedSketchId || selectedTextId) {
          e.preventDefault();
          brainRef.current?.finishDrag();
          if (selectedId) useStore.getState().removeElectrode(selectedId);
          else if (selectedSketchId) useStore.getState().removeSketch(selectedSketchId);
          else if (selectedTextId) useStore.getState().removeText(selectedTextId);
        }
        return;
      }
      const arrows: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
      };
      const delta = arrows[e.key];
      if (delta && (selectedId || selectedSketchId || selectedTextId)) {
        e.preventDefault();
        const pixels = e.shiftKey ? 10 : 2;
        nudgeSelection((delta[0] * pixels) / REF_W, (delta[1] * pixels) / REF_H, brainRef.current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    nudgeSelection,
    REF_H,
    redo,
    selectedId,
    selectedSketchId,
    selectedTextId,
    setSelected,
    setSelectedSketchId,
    setSelectedTextId,
    undo,
  ]);

  const brainRef = useRef<BrainView>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [showWires, setShowWires] = useState(false);
  const [wireOpacity, setWireOpacity] = useState(45);
  const opacity = showWires ? wireOpacity : 100;
  const [surface, setSurface] = useState<Cortex | null>(null);
  const [exportCurrent, setExportCurrent] = useState(false);
  const waitingFor3D = figure === "3d" && !surface;
  const exportDisabled = busy !== null || waitingFor3D;
  const [panelWidth, setPanelWidth] = useState(340);
  const resizingRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const PANEL_MIN = 260;
  const PANEL_MAX = 640;

  const onResizePointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    resizingRef.current = { startX: e.clientX, startWidth: panelWidth };
  };
  const onResizePointerMove = (e: React.PointerEvent) => {
    if (!resizingRef.current) return;
    const delta = resizingRef.current.startX - e.clientX; // dragging left grows the panel
    const next = Math.min(PANEL_MAX, Math.max(PANEL_MIN, resizingRef.current.startWidth + delta));
    setPanelWidth(next);
  };
  const onResizePointerUp = () => {
    resizingRef.current = null;
  };

  const baseFilename = () => (patientLabel.trim() ? patientLabel.trim().replace(/\s+/g, "_") : "ieegmap_export");

  const runExport = async (kind: "png" | "pdf" | "pptx") => {
    const brain = brainRef.current;
    if (!brain || exportDisabled) return;
    const current = figure === "3d" && exportCurrent;
    const filename = baseFilename() + (current ? "_current" : "");
    setBusy(kind);
    try {
      if (kind === "png") {
        exportWorkspacePng((await brain.capture(current, 3)).image, filename);
      } else if (kind === "pdf") {
        const [overview, currentView] = await Promise.all([
          brain.capture(false, 2),
          current ? brain.capture(true, 2) : undefined,
        ]);
        await exportWorkspacePdf({
          overview: overview.image,
          currentView,
          electrodes,
          patientLabel,
          planNotes,
          filename,
        });
      } else {
        await exportWorkspacePptx({
          figure,
          ...brain.snapshot(),
          currentView: current ? await brain.capture(true, 3) : undefined,
          patientLabel,
          planNotes,
          showNames,
          filename,
        });
      }
    } catch (err) {
      console.error(err);
      window.alert("Export failed. See console for details.");
    } finally {
      setBusy(null);
    }
  };

  const handleSaveIeegmap = () => {
    const file = exportPlanFile();
    saveIeegmapFile(file, baseFilename());
  };

  return (
    <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
      <div className="planner-workspace">
        <div className="planner-toolbar">
          <div className="planner-row planner-top">
            <div className="planner-group case-tools">
              <input
                value={patientLabel}
                onChange={(e) => setPatientLabel(e.target.value)}
                placeholder="Patient / case label"
                aria-label="Patient / case label"
                title="Patient / case label (not stored in cloud)"
              />
              <button className="btn btn-sm" onClick={() => setNotesOpen(v => !v)} aria-expanded={notesOpen}>
                Plan Notes
              </button>
            </div>
            <div className="planner-group view-tools">
              <FigureToggle />
              <ToggleButton active={showNames} onClick={toggleShowNames}>Show Names</ToggleButton>
              {figure === "3d" && (
                <button className={`btn btn-sm${showWires ? " btn-primary" : ""}`} aria-pressed={showWires} disabled={waitingFor3D}
                  title="Show stereo-EEG leads and include front, side and top views in PowerPoint"
                  onClick={() => setShowWires(v => !v)}>
                  Show wires
                </button>
              )}
            </div>
          </div>
          <div className="planner-row planner-edit">
            <div className="planner-group edit-tools">
              <ToggleButton active={drawMode} onClick={() => setDrawMode(!drawMode)}>✏️ Draw Area</ToggleButton>
              <ToggleButton active={textMode} onClick={() => setTextMode(!textMode)}>T Add Text</ToggleButton>
              <div className="planner-group history-tools" title="Undo / redo (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z)">
                <button className="btn btn-sm" disabled={undoCount === 0} onClick={undo}>↶ Undo</button>
                <button className="btn btn-sm" disabled={redoCount === 0} onClick={redo}>↷ Redo</button>
              </div>
            </div>
            {drawMode && (
              <div className="planner-group draft-tools">
                <input type="color" value={sketchDraftColor} title="Sketch color"
                  onChange={e => setSketchDraft({ color: e.target.value })} />
                <input type="range" min={0.1} max={0.8} step={0.05} value={sketchDraftOpacity}
                  onChange={e => setSketchDraft({ opacity: Number(e.target.value) })} title="Sketch opacity" />
                <span>Trace freehand on canvas</span>
              </div>
            )}
            {textMode && (
              <div className="planner-group draft-tools">
                <input type="text" value={textDraft.content} placeholder="Label text"
                  onChange={e => setTextDraft({ content: e.target.value })} />
                <input type="color" value={textDraft.color} title="Text color"
                  onChange={e => setTextDraft({ color: e.target.value })} />
                <input type="range" min={12} max={72} step={1} value={textDraft.fontSize}
                  onChange={e => setTextDraft({ fontSize: Number(e.target.value) })} title="Text size" />
                <span>Click the canvas to place</span>
              </div>
            )}
            {figure === "3d" && (
              <label className="brain-opacity" title="Lower the surface opacity to reveal the full electrode paths. At 0% the cortex and red guides disappear.">
                Brain opacity
                <input type="range" min="0" max="100" step="5" value={opacity} disabled={waitingFor3D}
                  aria-label="Brain opacity" aria-valuetext={`${opacity}%`}
                  onChange={e => {
                    const value = e.currentTarget.valueAsNumber;
                    // Return to the solid view without losing the Show wires preset.
                    if (value < 100) setWireOpacity(value);
                    setShowWires(value < 100);
                  }} />
                <span>{opacity}%</span>
              </label>
            )}
          </div>
          <div className="planner-row planner-output">
            <button className="btn btn-sm" onClick={handleSaveIeegmap}>Save .ieegmap</button>
            <div className="planner-group export-tools">
              {figure === "3d" && (
                <div className="export-angles" role="group" aria-label="Export angle">
                  <button className="btn btn-sm" aria-pressed={!exportCurrent} disabled={exportDisabled}
                    title="Use the standard angles regardless of rotation and zoom"
                    onClick={() => setExportCurrent(false)}>Standard</button>
                  <button className="btn btn-sm" aria-pressed={exportCurrent} disabled={exportDisabled}
                    title="Capture the visible angle and zoom. PDF and PowerPoint open on this view, followed by standard views."
                    onClick={() => setExportCurrent(true)}>Current angle</button>
                </div>
              )}
              <div className="planner-group export-formats">
                {(["png", "pdf", "pptx"] as const).map(kind => (
                  <button key={kind} className={`btn btn-sm${kind === "pptx" ? " btn-primary" : ""}`}
                    disabled={exportDisabled} onClick={() => runExport(kind)}>
                    {busy === kind ? "Exporting…" : `Export ${kind.toUpperCase()}`}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {autosaveFailed && (
          <div role="alert" style={{ padding: "8px 20px", color: "var(--danger)", background: "var(--danger-soft)" }}>
            Autosave failed. Use Save .ieegmap to keep your changes before leaving this page.
          </div>
        )}
        {notesOpen && (
          <div style={{ padding: "10px 20px", borderBottom: "1px solid var(--line)", background: "var(--surface-2)" }}>
            <textarea
              value={planNotes}
              onChange={(e) => setPlanNotes(e.target.value)}
              placeholder="Plan-level notes (included on the Notes export page/slide)"
              rows={3}
              style={{
                width: "100%",
                maxWidth: 900,
                border: "1px solid var(--line-strong)",
                borderRadius: 8,
                padding: 10,
                fontSize: 13,
                resize: "vertical",
              }}
            />
          </div>
        )}

        <div className="scroll" style={{ flex: 1, padding: 20, minHeight: 0 }}>
          <div style={{ background: "#fff", margin: "0 auto", width: "100%", maxWidth: 980 }}>
            <BrainCanvas ref={brainRef} opacity={showWires ? opacity / 100 : null}
              exportCurrent={exportCurrent} onReadyChange={setSurface} />
          </div>
        </div>
      </div>

      <div
        onPointerDown={onResizePointerDown}
        onPointerMove={onResizePointerMove}
        onPointerUp={onResizePointerUp}
        onPointerLeave={onResizePointerUp}
        title="Drag to resize"
        style={{
          width: 6,
          flexShrink: 0,
          cursor: "col-resize",
          background: "var(--line)",
          touchAction: "none",
        }}
        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--accent)")}
        onMouseLeave={(e) => {
          if (!resizingRef.current) e.currentTarget.style.background = "var(--line)";
        }}
      />
      <div style={{ width: panelWidth, flexShrink: 0, borderLeft: "1px solid var(--line)", background: "var(--surface)" }}>
        <ElectrodePanel surface={figure === "3d" ? surface : null}
          revealWires={() => setShowWires(true)}
          onMarkerAdded={() => {
            brainRef.current?.leaveFocus();
            setShowWires(true);
          }} />
      </div>
    </div>
  );
}

/** Switch between the brain figures. Each plan remembers which figure it was made on. */
function FigureToggle() {
  const figure = useStore((s) => s.figure);
  const setFigure = useStore((s) => s.setFigure);
  const hasContent = useStore((s) => s.electrodes.length + s.sketches.length + s.texts.length > 0);

  const choose = (id: FigureId) => {
    if (id === figure) return;
    if (
      hasContent &&
      !window.confirm(
        `Switch to the ${FIGURES[id].label.toLowerCase()}?\n\n` +
          "Your electrodes, areas and text keep the same relative positions on the image, but the two " +
          "figures are drawn differently, so markers will not sit on the same anatomy. Review their " +
          "placement after switching. You can switch back at any time."
      )
    ) {
      return;
    }
    setFigure(id);
  };

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6 }} title="Brain figure used for this plan">
      <span style={{ fontSize: 12, color: "var(--muted)" }}>Figure</span>
      <FigureSegmented value={figure} onChange={choose} />
    </div>
  );
}

function ToggleButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      className="btn btn-sm"
      onClick={onClick}
      aria-pressed={active}
      style={{
        background: active ? "var(--accent)" : "var(--surface)",
        borderColor: active ? "var(--accent)" : "var(--line-strong)",
        color: active ? "var(--accent-ink)" : "var(--ink)",
      }}
    >
      {children}
    </button>
  );
}
