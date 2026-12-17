import { useEffect, useRef, useState } from "react";
import { hasStoredSession, clearSession, getStoredSessionFigure, startNewPlan, savePlanToDb } from "../db/db";
import type { AppConfig, FigureId } from "../types";
import { parsePlanFile } from "../lib/export/ieegmap";
import { FIGURES, loadFigurePref } from "../lib/figures";
import FigureSegmented from "../components/FigureSegmented";
import Mark from "../components/Mark";
import { hasReviewSession, clearReviewSession, importReviewSession } from "../lib/reviewSession";

const GUIDE = "https://github.com/ieegsuite/iEEGsuite.github.io";
const col: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 10 };

function SessionCard({ text, onDiscard, onRestore }: { text: React.ReactNode; onDiscard: () => void; onRestore: () => void }) {
  return (
    <div className="card" style={{ padding: "12px 14px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <div style={{ fontSize: 13.5 }}>
        <strong>Previous session found.</strong>
        <div style={{ color: "var(--muted)", marginTop: 2 }}>{text}</div>
      </div>
      <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
        <button className="btn btn-sm" onClick={onDiscard}>Discard</button>
        <button className="btn btn-sm btn-primary" onClick={onRestore}>Restore</button>
      </div>
    </div>
  );
}

function Section({ title, blurb, children }: { title: string; blurb: string; children: React.ReactNode }) {
  return (
    <section className="card suite-col">
      <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700, letterSpacing: "-0.01em" }}>{title}</h2>
      <p style={{ margin: "4px 0 16px", color: "var(--muted)", fontSize: 14 }}>{blurb}</p>
      <div style={col}>{children}</div>
    </section>
  );
}

function MapSection() {
  const go = () => window.location.assign(`${import.meta.env.BASE_URL}ieegmap/`);
  const fileRef = useRef<HTMLInputElement>(null);
  const [found, setFound] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fig, setFig] = useState<FigureId>(() => loadFigurePref());
  const [sessFig, setSessFig] = useState<FigureId | null>(null);

  useEffect(() => {
    hasStoredSession().then(setFound);
    getStoredSessionFigure().then(setSessFig);
  }, []);

  const onNew = async () => {
    if (found && !window.confirm("Starting a new plan will discard the previous session. Continue?")) return;
    await startNewPlan(fig);
    go();
  };
  const onRestore = () => go();
  const onDiscard = async () => {
    if (!window.confirm("Discard the previous plan stored in this browser?")) return;
    await clearSession(); setFound(false); setSessFig(null);
  };
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr(null);
    try {
      const parsed = parsePlanFile(await file.text());
      await savePlanToDb(parsed);
      go();
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not read that file.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <Section title="iEEGmap" blurb="Interactive 3D and 2D electrode planning.">
      {found && (
        <SessionCard
          onDiscard={onDiscard}
          onRestore={onRestore}
          text={<>Restore it or discard to start clean.{sessFig && <> Made on the {FIGURES[sessFig].label.toLowerCase()}.</>}</>}
        />
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: 12.5, color: "var(--muted)" }}>Brain figure for a new plan</span>
        <FigureSegmented value={fig} onChange={setFig} full />
      </div>
      <button className="btn btn-primary" onClick={onNew} style={{ padding: "12px 16px" }}>New Plan</button>
      <button className="btn" onClick={onRestore} disabled={!found}>Restore Last Session</button>
      <button className="btn" onClick={() => fileRef.current?.click()}>Import .ieegmap</button>
      <input ref={fileRef} type="file" accept=".ieegmap,.seegmap,.seegplan,application/json" style={{ display: "none" }} onChange={onFile} />
      {err && <div role="alert" style={{ color: "var(--danger)", fontSize: 12.5 }}>{err}</div>}
      <div style={{ color: "var(--faint)", fontSize: 11.5 }}>
        Restoring or importing a plan uses the figure it was made on. You can switch figures later from the planner.
      </div>
    </Section>
  );
}

function ReviewSection() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [found, setFound] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { hasReviewSession().then(setFound); }, []);

  const open = () => window.location.assign(`${import.meta.env.BASE_URL}ieegreview/`);
  const onNew = async () => {
    if (found && !window.confirm("Starting a new review will discard the previous session. Continue?")) return;
    await clearReviewSession();
    open();
  };
  const onDiscard = async () => {
    if (!window.confirm("Discard the previous review stored in this browser?")) return;
    await clearReviewSession(); setFound(false);
  };
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr(null);
    try {
      if (found && !window.confirm("Importing will replace the previous review session. Continue?")) return;
      await importReviewSession(file);
      open();
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not read that file.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <Section title="iEEGreview" blurb="Explore named contacts on a T1 MRI in 3D and export the views to PowerPoint.">
      {found && <SessionCard onDiscard={onDiscard} onRestore={open} text="Restore it or discard to start clean." />}
      <button className="btn btn-primary" onClick={onNew} style={{ padding: "12px 16px" }}>New Review</button>
      <button className="btn" onClick={open} disabled={!found}>Restore Last Session</button>
      <button className="btn" onClick={() => fileRef.current?.click()}>Import .ieegrev</button>
      <input ref={fileRef} type="file" accept=".ieegrev" style={{ display: "none" }} onChange={onFile} />
      {err && <div style={{ color: "var(--danger)", fontSize: 12.5 }}>{err}</div>}
      <div style={{ color: "var(--faint)", fontSize: 11.5 }}>
        The T1, contacts and results are loaded on the review page and never leave your computer.
      </div>
    </Section>
  );
}

export default function Home() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}app-config.json`).then((r) => r.json()).then(setConfig).catch(() => setConfig(null));
  }, []);
  const contact = config ? [config.institution, config.contact, config.email, config.phone].filter(Boolean).join(" | ") : "";

  return (
    <div style={{ flex: 1, display: "flex", justifyContent: "center", padding: 24 }}>
      <div style={{ width: "100%", maxWidth: 980, textAlign: "center", display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", justifyContent: "center", marginBottom: 18 }}><Mark size={52} /></div>
        <h1 style={{ margin: 0, fontSize: 34, fontWeight: 700, letterSpacing: "-0.02em" }}>iEEGsuite</h1>
        <p style={{ marginTop: 8, marginBottom: 0, color: "var(--muted)", fontSize: 15.5 }}>
          <span>Visualization tools to plan and review human intracranial EEG.</span>
          <br />
          <a href={GUIDE} target="_blank" rel="noreferrer" style={{ color: "inherit", textDecoration: "underline" }}>
            Refer to {GUIDE} for guidance.
          </a>
        </p>
        <div
          className="card"
          style={{ marginTop: 22, padding: "12px 16px", fontSize: 12.5, color: "var(--danger)", background: "var(--danger-soft)", border: "1px solid rgba(180,67,47,0.2)", textAlign: "left", lineHeight: 1.45 }}
        >
          <strong>For intracranial EEG planning and review. Not intended to replace physician assessment or not approved for clinical use.</strong>
        </div>
        <div className="suite-cols">
          <MapSection />
          <ReviewSection />
        </div>
        {contact && (
          <div style={{ marginTop: "auto", paddingTop: 28 }}>
            <div style={{ paddingTop: 16, borderTop: "1px solid var(--line)", fontSize: 12.5, color: "var(--muted)" }}>{contact}</div>
          </div>
        )}
      </div>
    </div>
  );
}
