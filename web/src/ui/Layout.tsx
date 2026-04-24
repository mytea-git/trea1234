import { lazy, Suspense, useMemo, useState } from "react";
import { NavLink, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { Activity, Folder, Settings, SquareTerminal, Sparkles } from "lucide-react";
import { cn } from "../lib/cn";
import { Button } from "../components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "../components/ui/dialog";
import { Badge } from "../components/ui/badge";
import { apiJson } from "./api";
import { clearJwt } from "./auth";
import { ErrorBoundary } from "./ErrorBoundary";
import { Loading } from "./Loading";
import { AgentDrawer } from "./components/AgentDrawer";
import { useHealth } from "./hooks/useHealth";

const AgentsPage = lazy(() => import("./pages/AgentsPage").then((m) => ({ default: m.AgentsPage })));
const FilesPage = lazy(() => import("./pages/FilesPage").then((m) => ({ default: m.FilesPage })));
const ConsolePage = lazy(() => import("./pages/ConsolePage").then((m) => ({ default: m.ConsolePage })));
const TerminalPage = lazy(() => import("./pages/TerminalPage").then((m) => ({ default: m.TerminalPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));

function HealthDot({ status }: { status: "ok" | "warn" | "bad" }) {
  const cls =
    status === "ok"
      ? "bg-[rgba(12,255,214,0.95)] shadow-[0_0_0_4px_rgba(12,255,214,0.12),0_0_28px_rgba(12,255,214,0.28)]"
      : status === "warn"
        ? "bg-[rgba(255,210,110,0.95)] animate-pulse shadow-[0_0_0_4px_rgba(255,210,110,0.12),0_0_28px_rgba(255,210,110,0.2)]"
        : "bg-[rgba(255,82,82,0.95)] animate-pulse shadow-[0_0_0_4px_rgba(255,82,82,0.12),0_0_28px_rgba(255,82,82,0.22)]";
  return <span className={cn("inline-block h-2.5 w-2.5 rounded-full", cls)} />;
}

export function Layout() {
  const nav = useNavigate();
  const { health, error } = useHealth();
  const [aboutOpen, setAboutOpen] = useState(false);
  const [version, setVersion] = useState<any>(null);

  const status = useMemo(() => {
    if (error) return "warn";
    if (!health) return "warn";
    return health.data?.openclaw?.ok ? "ok" : "bad";
  }, [health, error]);

  const logout = async () => {
    try {
      await apiJson("/api/auth/logout", { method: "POST" });
    } catch {}
    clearJwt();
    nav("/login");
  };

  const loadAbout = async () => {
    try {
      const r = await apiJson<any>("/api/control/version");
      setVersion(r.data);
    } catch {
      setVersion(null);
    }
  };

  const NavItem = (props: { to: string; label: string; icon: React.ReactNode }) => (
    <NavLink
      to={props.to}
      className={({ isActive }) =>
        cn(
          "group relative flex items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground transition hover:text-foreground",
          isActive && "active text-foreground"
        )
      }
    >
      <span className="opacity-80 transition group-hover:opacity-100">{props.icon}</span>
      <span className="tracking-tight">{props.label}</span>
      <span className="pointer-events-none absolute inset-x-2 -bottom-[7px] h-px bg-transparent group-[.active]:bg-[linear-gradient(90deg,transparent,rgba(12,255,214,0.85),transparent)]" />
    </NavLink>
  );

  return (
    <div className="flex h-full flex-col">
      <div className="pointer-events-none absolute inset-0 bg-grid opacity-55" />
      <header className="relative z-10 h-14 flex-shrink-0 border-b border-border/70 bg-black/20 backdrop-blur-xl">
        <div className="mx-auto flex h-full max-w-[1280px] items-center justify-between px-4">
          <div className="flex items-center gap-3">
            <AgentDrawer />
          </div>
          <nav className="flex items-center gap-1">
            <NavItem to="/agents" label="智能体" icon={<Sparkles className="h-4 w-4" />} />
            <NavItem to="/files" label="文件夹" icon={<Folder className="h-4 w-4" />} />
            <NavItem to="/console" label="控制台" icon={<Activity className="h-4 w-4" />} />
            <NavItem to="/terminal" label="终端" icon={<SquareTerminal className="h-4 w-4" />} />
            <NavItem to="/settings" label="设置" icon={<Settings className="h-4 w-4" />} />
          </nav>
          <div className="flex items-center gap-3">
            <Dialog
              open={aboutOpen}
              onOpenChange={(v) => {
                setAboutOpen(v);
                if (v) void loadAbout();
              }}
            >
              <DialogTrigger asChild>
                <button className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground transition hover:bg-muted hover:text-foreground">
                  <HealthDot status={status as any} />
                  <span className="hidden sm:inline">健康</span>
                </button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>系统状态</DialogTitle>
                  <DialogDescription>来自 /api/health 与运行时信息。</DialogDescription>
                </DialogHeader>
                <div className="mt-4 grid gap-3">
                  <div className="rounded-lg border border-border bg-black/30 p-4">
                    <div className="flex items-center justify-between">
                      <div className="text-sm text-muted-foreground">OpenClaw</div>
                      <Badge variant={health?.data?.openclaw?.ok ? "ok" : "bad"}>{health?.data?.openclaw?.ok ? "Healthy" : "Unhealthy"}</Badge>
                    </div>
                    <div className="mt-2 text-xs text-muted-foreground">{health?.data?.openclaw?.message || "—"}</div>
                  </div>
                  <div className="rounded-lg border border-border bg-black/30 p-4">
                    <div className="flex items-center justify-between">
                      <div className="text-sm text-muted-foreground">R2</div>
                      <Badge variant={health?.data?.r2?.ok ? "ok" : health?.data?.r2 ? "warn" : "default"}>{health?.data?.r2?.ok ? "Connected" : health?.data?.r2 ? "Warning" : "—"}</Badge>
                    </div>
                    <div className="mt-2 text-xs text-muted-foreground">{health?.data?.r2?.message || "—"}</div>
                  </div>
                  <div className="rounded-lg border border-border bg-black/30 p-4">
                    <div className="flex items-center justify-between">
                      <div className="text-sm text-muted-foreground">版本</div>
                      <Badge variant="default">Runtime</Badge>
                    </div>
                    <div className="mt-2 grid gap-1 text-sm">
                      <div>openclaw: {version?.openclaw || "—"}</div>
                      <div>node: {version?.node || "—"}</div>
                    </div>
                  </div>
                </div>
              </DialogContent>
            </Dialog>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="h-9 w-9 rounded-full border border-border/80 bg-black/30 text-sm font-semibold shadow-[0_0_0_4px_rgba(255,255,255,0.04)] transition hover:bg-muted">
                  OC
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setAboutOpen(true)}>关于本系统</DropdownMenuItem>
                <DropdownMenuItem onSelect={logout}>退出登录</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      <main className="relative z-0 flex-1 overflow-hidden">
        <div className="mx-auto h-full max-w-[1280px] px-4 py-5">
          <div className="h-full overflow-auto rounded-xl border border-border/60 bg-black/20 backdrop-blur-xl">
            <div className="h-full p-5">
              <ErrorBoundary>
                <Suspense fallback={<Loading />}>
                  <Routes>
                    <Route path="/" element={<Navigate to="/agents" replace />} />
                    <Route path="/agents" element={<AgentsPage />} />
                    <Route path="/files" element={<FilesPage />} />
                    <Route path="/console" element={<ConsolePage />} />
                    <Route path="/terminal" element={<TerminalPage />} />
                    <Route path="/settings" element={<SettingsPage />} />
                    <Route path="*" element={<Navigate to="/agents" replace />} />
                  </Routes>
                </Suspense>
              </ErrorBoundary>
            </div>
          </div>
        </div>
      </main>

      <footer className="relative z-10 flex h-10 flex-shrink-0 items-center justify-center gap-2 border-t border-border/50 bg-black/20 px-4 text-xs text-muted-foreground backdrop-blur-xl">
        <span className="tracking-tight">OpenClaw Admin</span>
        <span className="opacity-70">·</span>
        <span>HF Spaces</span>
        <span className="opacity-70">·</span>
        <span>7860</span>
      </footer>
    </div>
  );
}

