import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { getJwt } from "./auth";
import { Loading } from "./Loading";

const LoginPage = lazy(() => import("./pages/LoginPage").then((m) => ({ default: m.LoginPage })));
const Layout = lazy(() => import("./Layout").then((m) => ({ default: m.Layout })));

function PrivateRoute({ children }: { children: React.ReactNode }) {
  const loc = useLocation();
  const jwt = getJwt();
  if (!jwt) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <>{children}</>;
}

export function App() {
  return (
    <Suspense fallback={<Loading />}>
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
    </Suspense>
  );
}
