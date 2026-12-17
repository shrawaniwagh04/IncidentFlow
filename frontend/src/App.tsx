import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AdminUsersPage } from "./modules/access-control/AdminUsersPage";
import { AuthProvider, useAuth } from "./modules/access-control/AuthContext";
import { LoginPage } from "./modules/access-control/LoginPage";
import { UserMenu } from "./modules/access-control/UserMenu";
import { AdminCatalogPage } from "./modules/incident-lifecycle/AdminCatalogPage";
import { DeclarePage } from "./modules/incident-lifecycle/DeclarePage";
import { IncidentPage } from "./modules/incident-lifecycle/IncidentPage";
import { TimelinePage } from "./modules/incident-timeline/TimelinePage";
import { DashboardPage } from "./modules/incident-visibility/DashboardPage";
import { IncidentDetailPage } from "./modules/incident-visibility/IncidentDetailPage";
import { IncidentListPage } from "./modules/incident-visibility/IncidentListPage";

const client = new QueryClient();

function RequireAuth({ admin, children }: { admin?: boolean; children: ReactElement }) {
  const { me, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <p>Loading…</p>;
  if (!me) return <Navigate to={`/login?returnTo=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (admin && me.role !== "admin") return <main><h1>Not allowed</h1><p>Your role is {me.role}; this page needs Admin.</p></main>;
  return children;
}

function Shell() {
  const { me } = useAuth();
  return (
    <>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0.5rem 1rem" }}>
        <nav style={{ display: "flex", gap: "1rem", alignItems: "center" }}>
          <strong>Incident Flow</strong>
          {me && <Link to="/">Dashboard</Link>}
          {me && <Link to="/incidents">Incidents</Link>}
          {me && me.role !== "stakeholder" && <Link to="/incidents/new">Declare incident</Link>}
          {me?.role === "admin" && <Link to="/admin/catalog">Catalog</Link>}
          {me?.role === "admin" && <Link to="/admin/users">Users</Link>}
        </nav>
        <UserMenu />
      </header>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/admin/users" element={<RequireAuth admin><AdminUsersPage /></RequireAuth>} />
        <Route path="/admin/catalog" element={<RequireAuth admin><AdminCatalogPage /></RequireAuth>} />
        <Route path="/incidents/new" element={<RequireAuth><DeclarePage /></RequireAuth>} />
        <Route path="/incidents" element={<RequireAuth><IncidentListPage /></RequireAuth>} />
        <Route path="/incidents/:publicId" element={<RequireAuth><IncidentDetailPage /></RequireAuth>} />
        <Route path="/incidents/:publicId/manage" element={<RequireAuth><IncidentPage /></RequireAuth>} />
        <Route path="/incidents/:publicId/timeline" element={<RequireAuth><TimelinePage /></RequireAuth>} />
        <Route path="/" element={<RequireAuth><DashboardPage /></RequireAuth>} />
        <Route path="*" element={<RequireAuth><main><h1>Page not found</h1><p><Link to="/">Back to the dashboard</Link></p></main></RequireAuth>} />
      </Routes>
    </>
  );
}

export function App() {
  return (
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <AuthProvider>
          <Shell />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
