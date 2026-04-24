import { useEffect, useMemo, useRef, useState } from "react";
import ActivityCalendar, { Activity } from "react-activity-calendar";
import Editor from "@monaco-editor/react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Badge } from "../../components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "../../components/ui/dialog";
import { apiJson } from "../api";
import { cn } from "../../lib/cn";

type ActivityResp = { data: { date: string; count: number }[] };
type HealthResp = any;

export function AgentsPage() {
  const [activity, setActivity] = useState<Activity[]>([]);
  const [health, setHealth] = useState<HealthResp | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [content, setContent] = useState<string>("");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const saveTimer = useRef<number | null>(null);

  const load = async () => {
    const [a, h] = await Promise.all([apiJson<ActivityResp>("/api/stats/activity"), apiJson<HealthResp>("/api/health")]);
    setHealth(h);
    setActivity(a.data.map((d) => ({ date: d.date, count: d.count })));
    const fl = await apiJson<{ data: string[] }>("/api/files/list?dir=workspace");
    const md = fl.data.filter((f) => f.toLowerCase().endsWith(".md"));
    setFiles(md);
    if (!activeFile && md[0]) setActiveFile(`workspace/${md[0]}`);
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!activeFile) return;
    apiJson<{ data: string }>(`/api/files/read?path=${encodeURIComponent(activeFile)}`)
      .then((r) => {
        setContent(r.data);
        setSaveState("idle");
      })
      .catch(() => setSaveState("error"));
  }, [activeFile]);

  const todayCount = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return activity.find((a) => a.date === today)?.count || 0;
  }, [activity]);

  const scheduleSave = (next: string) => {
    setContent(next);
    if (!activeFile) return;
    setSaveState("saving");
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(async () => {
      try {
        await apiJson("/api/files/write", { method: "POST", body: JSON.stringify({ path: activeFile, content: next }) });
        setSaveState("saved");
        setTimeout(() => setSaveState("idle"), 1200);
      } catch {
        setSaveState("error");
      }
    }, 2000);
  };

  const deleteFile = async (p: string) => {
    await apiJson(`/api/files/delete?path=${encodeURIComponent(p)}`, { method: "DELETE" });
    const base = p.replace(/^workspace\//, "");
    setFiles((prev) => prev.filter((x) => x !== base));
    if (activeFile === p) {
      setActiveFile(null);
      setContent("");
    }
  };

  const statusBadge = useMemo(() => {
    const ok = !!health?.data?.openclaw?.ok;
    return ok ? <Badge variant="ok">Online</Badge> : <Badge variant="bad">Offline</Badge>;
  }, [health]);

  const saveLabel = saveState === "saved" ? "已保存" : saveState === "saving" ? "保存中..." : saveState === "error" ? "保存失败" : "—";

  return (
    <div className="grid h-full grid-cols-1 gap-5 xl:grid-cols-[420px_1fr]">
      <div className="space-y-5">
        <Card>
          <CardHeader>
            <CardTitle>状态概览</CardTitle>
            <CardDescription>OpenClaw 运行状态、今日次数、最近修复。</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            <div className="flex items-center justify-between rounded-lg border border-border bg-black/30 p-3">
              <div className="text-sm text-muted-foreground">OpenClaw</div>
              {statusBadge}
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border bg-black/30 p-3">
              <div className="text-sm text-muted-foreground">今日聊天次数</div>
              <div className="text-sm">{todayCount}</div>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border bg-black/30 p-3">
              <div className="text-sm text-muted-foreground">最近修复</div>
              <div className="text-sm">{health?.data?.lastRepair?.message || "—"}</div>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={load}>
                刷新
              </Button>
              <Button variant="ghost" onClick={() => setActiveFile(null)}>
                取消选择
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>聊天活跃热力图</CardTitle>
            <CardDescription>按天聚合，覆盖最近一年。</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="rounded-xl border border-border bg-black/30 p-3">
              {activity.length ? (
                <ActivityCalendar
                  data={activity}
                  blockRadius={4}
                  blockSize={12}
                  blockMargin={4}
                  colorScheme="dark"
                  labels={{ totalCount: "{{count}} 次（过去一年）" }}
                  theme={{
                    light: ["#0b0f17", "rgba(12,255,214,0.15)", "rgba(12,255,214,0.32)", "rgba(12,255,214,0.55)", "rgba(12,255,214,0.85)"],
                    dark: ["#0b0f17", "rgba(12,255,214,0.15)", "rgba(12,255,214,0.32)", "rgba(12,255,214,0.55)", "rgba(12,255,214,0.85)"]
                  }}
                />
              ) : (
                <div className="p-4 text-sm text-muted-foreground">暂无数据</div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="h-full overflow-hidden">
        <CardHeader className="flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>MD 文档编辑</CardTitle>
            <CardDescription>workspace/*.md · 2 秒防抖自动保存</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={saveState === "error" ? "bad" : saveState === "saving" ? "warn" : "default"}>{saveLabel}</Badge>
            <NewFileDialog
              onCreate={async (name) => {
                const p = `workspace/${name.endsWith(".md") ? name : `${name}.md`}`;
                await apiJson("/api/files/write", { method: "POST", body: JSON.stringify({ path: p, content: "" }) });
                const next = [...files, p.replace(/^workspace\//, "")].sort();
                setFiles(next);
                setActiveFile(p);
              }}
            />
          </div>
        </CardHeader>
        <CardContent className="grid h-[calc(100%-92px)] grid-cols-[260px_1fr] gap-4">
          <div className="h-full overflow-auto rounded-lg border border-border bg-black/30 p-2">
            {files.length === 0 ? (
              <div className="p-3 text-sm text-muted-foreground">暂无 .md 文件</div>
            ) : (
              <div className="space-y-1">
                {files.map((f) => {
                  const p = `workspace/${f}`;
                  const active = activeFile === p;
                  return (
                    <div key={f} className={cn("group flex items-center justify-between gap-2 rounded-md px-2", active ? "bg-[rgba(12,255,214,0.10)]" : "hover:bg-muted")}>
                      <button
                        onClick={() => setActiveFile(p)}
                        className={cn(
                          "min-w-0 flex-1 truncate rounded-md px-2 py-2 text-left text-sm transition",
                          active ? "text-foreground" : "text-muted-foreground group-hover:text-foreground"
                        )}
                      >
                        {f}
                      </button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2 opacity-0 transition group-hover:opacity-100"
                        onClick={() => deleteFile(p)}
                      >
                        删除
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <div className="relative h-full overflow-hidden rounded-lg border border-border bg-black/30">
            {activeFile ? (
              <>
                <div className="absolute right-3 top-3 z-10 text-xs text-muted-foreground">{activeFile.replace(/^workspace\//, "")}</div>
                <Editor
                  height="100%"
                  language="markdown"
                  theme="vs-dark"
                  value={content}
                  options={{ minimap: { enabled: false }, wordWrap: "on", fontSize: 14, lineHeight: 20 }}
                  onChange={(v) => scheduleSave(v ?? "")}
                />
              </>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">选择左侧文件开始编辑</div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function NewFileDialog(props: { onCreate: (name: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const create = async () => {
    const n = name.trim();
    if (!n) return;
    setBusy(true);
    try {
      await props.onCreate(n);
      setName("");
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary">+ 新建</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>新建 Markdown</DialogTitle>
          <DialogDescription>会写入到 workspace/ 目录</DialogDescription>
        </DialogHeader>
        <div className="mt-4 space-y-3">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="docs.md" />
          <Button onClick={create} disabled={busy}>
            {busy ? "创建中..." : "创建"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
