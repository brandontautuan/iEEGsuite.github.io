import { useEffect } from "react";
import { Navigate, NavLink, Route, Routes } from "react-router-dom";
import { useStore } from "./store/useStore";
import Planner from "./pages/Planner";
import Settings from "./pages/Settings";
import AnatomyLibraryPage from "./pages/AnatomyLibrary";
import Mark from "./components/Mark";

export default function App() {
  const loadConfigs = useStore((s) => s.loadConfigs);
  const hydrateFromDB = useStore((s) => s.hydrateFromDB);
  const newPlan = useStore((s) => s.newPlan);
  const planRevision = useStore((s) => s.planRevision);

  const handleDiscardSession = async () => {
    if (!window.confirm("This clears the saved plan from this browser. Continue?")) return;
    await newPlan();
  };

  useEffect(() => {
    loadConfigs();
    hydrateFromDB();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div style={{ minHeight: "100%", display: "flex", flexDirection: "column" }}>
      {(
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "10px 20px",
            borderBottom: "1px solid var(--line)",
            background: "var(--surface)",
            position: "sticky",
            top: 0,
            zIndex: 20,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 15 }}>
            <a href={import.meta.env.BASE_URL} title="iEEGsuite home" style={{ display: "flex", alignItems: "center", gap: 9, textDecoration: "none", color: "var(--accent)", fontWeight: 500 }}>
              <Mark size={22} />
              <span>iEEGsuite</span>
            </a>
            <span style={{ color: "var(--muted)" }}>/</span>
            <span style={{ fontWeight: 700, letterSpacing: "-0.01em", color: "var(--ink)" }}>iEEGmap</span>
          </div>
          <nav style={{ display: "flex", gap: 4, alignItems: "center" }}>
            <NavTab to="/planner">Planner</NavTab>
            <NavTab to="/settings">Settings</NavTab>
            <NavTab to="/settings/anatomy">Anatomy Library</NavTab>
            <button className="btn btn-sm btn-danger" onClick={handleDiscardSession} style={{ marginLeft: 8, alignSelf: "center" }}>
              Discard Saved Plan
            </button>
          </nav>
        </header>
      )}
      <main style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <Routes>
          <Route path="/" element={<Navigate to="/planner" replace />} />
          <Route path="/planner" element={<Planner key={planRevision} />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/settings/anatomy" element={<AnatomyLibraryPage />} />
        </Routes>
      </main>
    </div>
  );
}

function NavTab({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <NavLink
      to={to}
      style={({ isActive }) => ({
        padding: "8px 14px",
        borderRadius: 8,
        fontSize: 13.5,
        fontWeight: 500,
        textDecoration: "none",
        color: isActive ? "var(--accent)" : "var(--muted)",
        background: isActive ? "var(--accent-soft)" : "transparent",
      })}
    >
      {children}
    </NavLink>
  );
}
