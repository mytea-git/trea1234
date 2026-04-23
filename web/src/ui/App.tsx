import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Layout } from "./Layout";
import { LoginPage } from "../ui/pages/LoginPage";
import { AgentsPage } from "../ui/pages/AgentsPage";
import { FilesPage } from "../ui/pages/FilesPage";
import { ConsolePage } from "../ui/pages/ConsolePage";
import { TerminalPage } from "../ui/pages/TerminalPage";
import { SettingsPage } from "../ui/pages/SettingsPage";
import { getJwt } from "../ui/auth";

function PrivateRoute({ children }: { children: React.ReactNode }) {
  const loc = useLocation();
  const jwt = getJwt();
  if (!jwt) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <>{children}</>;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/*"
        element={
          <PrivateRoute>
            <Layout />
          </PrivateRoute>
        }
      />
    </Routes>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/agents" replace />} />
      <Route path="/agents" element={<AgentsPage />} />
      <Route path="/files" element={<FilesPage />} />
      <Route path="/console" element={<ConsolePage />} />
      <Route path="/terminal" element={<TerminalPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="*" element={<Navigate to="/agents" replace />} />
    </Routes>
  );
}

