import { useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "../../components/ui/dialog";
import { Button } from "../../components/ui/button";
import { Textarea } from "../../components/ui/textarea";
import { cn } from "../../lib/cn";
import { apiFetch } from "../api";

type AgentEvent =
  | { type: "start" }
  | { type: "text"; text: string }
  | { type: "done" }
  | { type: "error"; message: string };

async function runAgent(message: string, onEvent: (e: AgentEvent) => void, signal: AbortSignal) {
  const res = await apiFetch("/api/agent/run", {
    method: "POST",
    body: JSON.stringify({ message }),
    signal
  });
  if (!res.ok || !res.body) {
    onEvent({ type: "error", message: `http_${res.status}` });
    return;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  while (true) {
    const r = await reader.read();
    if (r.done) break;
    buf += dec.decode(r.value, { stream: true });
    while (true) {
      const idx = buf.indexOf("\n\n");
      if (idx < 0) break;
      const chunk = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const dataLine = chunk
        .split("\n")
        .map((l) => l.trim())
        .find((l) => l.startsWith("data:"));
      if (!dataLine) continue;
      const json = dataLine.replace(/^data:\s*/, "");
      try {
        const evt = JSON.parse(json) as AgentEvent;
        onEvent(evt);
      } catch {}
    }
  }
}

export function AgentDrawer() {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [running, setRunning] = useState(false);
  const [out, setOut] = useState<string>("");
  const acRef = useRef<AbortController | null>(null);

  const canRun = useMemo(() => message.trim().length > 0 && !running, [message, running]);

  const start = async () => {
    if (!canRun) return;
    setRunning(true);
    setOut("");
    const ac = new AbortController();
    acRef.current = ac;
    try {
      await runAgent(
        message.trim(),
        (evt) => {
          if (evt.type === "text") setOut((p) => p + evt.text);
          if (evt.type === "error") setOut((p) => (p ? p + "\n" : "") + `Error: ${evt.message}`);
        },
        ac.signal
      );
    } finally {
      setRunning(false);
      acRef.current = null;
    }
  };

  const stop = () => {
    acRef.current?.abort();
    setRunning(false);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => (running && !v ? null : setOpen(v))}>
      <DialogTrigger asChild>
        <Button variant="secondary" className="gap-2">
          <span className="font-display">修复助手</span>
          <span className="text-xs text-muted-foreground">Agent</span>
        </Button>
      </DialogTrigger>
      <DialogContent className={cn("left-0 top-0 h-screen w-[min(560px,100vw)] translate-x-0 translate-y-0 rounded-none border-l-0 border-t-0 p-0", "fixed")}>
        <div className="h-full w-full overflow-hidden">
          <div className="bg-grid pointer-events-none absolute inset-0 opacity-60" />
          <div className="relative flex h-full flex-col">
            <div className="border-b border-border/80 px-6 py-5">
              <DialogHeader>
                <DialogTitle>修复助手</DialogTitle>
                <DialogDescription>描述现象，Agent 会读取日志与配置，并给出最小化修复方案。</DialogDescription>
              </DialogHeader>
            </div>
            <div className="flex flex-1 flex-col gap-4 overflow-auto px-6 py-5">
              <div className="space-y-2">
                <div className="text-sm text-muted-foreground">问题描述</div>
                <Textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="例如：启动失败，/healthz 返回 502；请帮我检查 openclaw.json"
                />
              </div>
              <div className="flex items-center gap-2">
                <Button onClick={start} disabled={!canRun}>
                  开始诊断
                </Button>
                <Button variant="ghost" onClick={stop} disabled={!running}>
                  停止
                </Button>
              </div>
              <div className="rounded-lg border border-border bg-black/30 p-4">
                <div className="text-xs text-muted-foreground">输出</div>
                <pre className={cn("mt-2 max-h-[52vh] overflow-auto whitespace-pre-wrap text-sm leading-relaxed", running ? "animate-shimmer bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.08),transparent)] bg-[length:200%_100%]" : "")}>
                  {out || "—"}
                </pre>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
