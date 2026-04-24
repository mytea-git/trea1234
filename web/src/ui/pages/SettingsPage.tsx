import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "../../components/ui/dialog";
import { apiJson } from "../api";
import { cn } from "../../lib/cn";

type ProviderItem = { name: string; baseUrl: string; apiKeyMasked: string; defaultModel?: string };
type ArchiveItem = { commit: string; at: string; message: string };

export function SettingsPage() {
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [form, setForm] = useState({ name: "", baseUrl: "https://openrouter.ai/api/v1", apiKey: "", defaultModel: "anthropic/claude-sonnet-4" });
  const [editing, setEditing] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const r = await apiJson<{ data: ProviderItem[] }>("/api/config/providers");
      setProviders(r.data);
      setMsg(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const saveProvider = async () => {
    setBusy("save-provider");
    try {
      await apiJson("/api/config/providers", { method: "POST", body: JSON.stringify(form) });
      setEditing(null);
      setForm({ name: "", baseUrl: "https://openrouter.ai/api/v1", apiKey: "", defaultModel: "anthropic/claude-sonnet-4" });
      await load();
      setMsg("已保存");
    } catch (e: any) {
      setMsg(e?.message?.includes("missing_api_key") ? "首次添加必须填写 API Key" : "保存失败");
    } finally {
      setBusy(null);
    }
  };

  const delProvider = async (name: string) => {
    setBusy(`del:${name}`);
    try {
      await apiJson(`/api/config/providers/${encodeURIComponent(name)}`, { method: "DELETE" });
      await load();
      setMsg("已删除");
    } catch {
      setMsg("删除失败");
    } finally {
      setBusy(null);
    }
  };

  const testProvider = async () => {
    setBusy("test-provider");
    setMsg(null);
    try {
      const r = await apiJson<any>("/api/config/test-provider", { method: "POST", body: JSON.stringify({ baseUrl: form.baseUrl, apiKey: form.apiKey, model: form.defaultModel }) });
      setMsg(r.ok ? `可用：${r.latencyMs}ms` : `失败：HTTP ${r.status}`);
    } catch {
      setMsg("测试失败");
    } finally {
      setBusy(null);
    }
  };

  const action = async (key: string, fn: () => Promise<any>) => {
    setBusy(key);
    setMsg(null);
    try {
      const r = await fn();
      setMsg(typeof r?.commit === "string" ? `完成：${r.commit}` : "完成");
    } catch (e: any) {
      setMsg(e?.message || "失败");
    } finally {
      setBusy(null);
    }
  };

  const editingMode = useMemo(() => (editing ? "编辑提供商" : "添加提供商"), [editing]);

  return (
    <div className="grid h-full grid-cols-1 gap-5 xl:grid-cols-[1fr_420px]">
      <Card>
        <CardHeader>
          <CardTitle>已配置提供商</CardTitle>
          <CardDescription>API Key 只显示部分字符，完整 Key 不会通过接口回传。</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="text-sm text-muted-foreground">{loading ? "加载中..." : `${providers.length} 个`}</div>
            <Button variant="secondary" onClick={load} disabled={loading}>
              刷新
            </Button>
          </div>
          <div className="overflow-hidden rounded-lg border border-border bg-black/30">
            <div className="grid grid-cols-[180px_1fr_220px_160px_210px] gap-0 border-b border-border bg-black/40 px-3 py-2 text-xs text-muted-foreground">
              <div>名称</div>
              <div>Base URL</div>
              <div>API Key</div>
              <div>默认模型</div>
              <div className="text-right">操作</div>
            </div>
            {providers.length === 0 ? (
              <div className="px-3 py-10 text-center text-sm text-muted-foreground">暂无配置</div>
            ) : (
              providers.map((p) => (
                <div key={p.name} className="grid grid-cols-[180px_1fr_220px_160px_210px] items-center gap-0 px-3 py-2 text-sm">
                  <div className="font-medium">{p.name}</div>
                  <div className="truncate text-muted-foreground">{p.baseUrl}</div>
                  <div className="font-mono text-xs text-muted-foreground">{p.apiKeyMasked}</div>
                  <div className="truncate text-muted-foreground">{p.defaultModel || "—"}</div>
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setEditing(p.name);
                        setForm({ name: p.name, baseUrl: p.baseUrl, apiKey: "", defaultModel: p.defaultModel || "" });
                      }}
                    >
                      编辑
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => delProvider(p.name)} disabled={busy === `del:${p.name}`}>
                      删除
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>

      <div className="space-y-5">
        <Card>
          <CardHeader>
            <CardTitle>{editingMode}</CardTitle>
            <CardDescription>保存后写入 ~/.openclaw/openclaw.json，并触发持久化同步。</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-2">
              <div className="text-sm text-muted-foreground">提供商名称</div>
              <Input value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} placeholder="openrouter" />
            </div>
            <div className="space-y-2">
              <div className="text-sm text-muted-foreground">Base URL</div>
              <Input value={form.baseUrl} onChange={(e) => setForm((p) => ({ ...p, baseUrl: e.target.value }))} placeholder="https://openrouter.ai/api/v1" />
            </div>
            <div className="space-y-2">
              <div className="text-sm text-muted-foreground">API Key</div>
              <Input value={form.apiKey} onChange={(e) => setForm((p) => ({ ...p, apiKey: e.target.value }))} placeholder="sk-..." type="password" />
              <div className="text-xs text-muted-foreground">编辑已有项时，留空代表不更新 Key。</div>
            </div>
            <div className="space-y-2">
              <div className="text-sm text-muted-foreground">默认模型</div>
              <Input value={form.defaultModel} onChange={(e) => setForm((p) => ({ ...p, defaultModel: e.target.value }))} placeholder="anthropic/claude-sonnet-4" />
            </div>
            <div className="flex gap-2">
              <Button onClick={saveProvider} disabled={busy === "save-provider" || !form.name || !form.baseUrl || (!editing && !form.apiKey)}>
                {busy === "save-provider" ? "保存中..." : "保存"}
              </Button>
              <Button variant="secondary" onClick={testProvider} disabled={busy === "test-provider" || !form.baseUrl || !form.apiKey}>
                {busy === "test-provider" ? "测试中..." : "测试连接"}
              </Button>
              {editing ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setEditing(null);
                    setForm({ name: "", baseUrl: "https://openrouter.ai/api/v1", apiKey: "", defaultModel: "anthropic/claude-sonnet-4" });
                  }}
                >
                  取消
                </Button>
              ) : null}
            </div>
            {msg ? (
              <div className={cn("rounded-md border px-3 py-2 text-sm", msg.includes("失败") ? "border-destructive/30 bg-destructive/10 text-destructive" : "border-border bg-black/30 text-foreground")}>
                {msg}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>快捷操作</CardTitle>
            <CardDescription>更新 / 重启 / 归档 / 回滚 / 强制同步</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => action("update", () => apiJson("/api/control/update", { method: "POST" }))} disabled={!!busy}>
                更新 OpenClaw
              </Button>
              <Button variant="secondary" onClick={() => action("restart", () => apiJson("/api/control/restart", { method: "POST" }))} disabled={!!busy}>
                重启 OpenClaw
              </Button>
              <Button variant="secondary" onClick={() => action("sync", () => apiJson("/api/control/sync-r2", { method: "POST" }))} disabled={!!busy}>
                强制同步到 R2
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => action("archive", () => apiJson("/api/control/archive", { method: "POST" }))} disabled={!!busy}>
                备份到 HF Dataset
              </Button>
              <RollbackDialog busy={busy} onRollback={(commit) => action("rollback", () => apiJson("/api/control/rollback", { method: "POST", body: JSON.stringify({ commit }) }))} />
            </div>
            <div className="mt-1 text-xs text-muted-foreground">归档/回滚依赖 HF_TOKEN + HF_DATASET_REPO。</div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function RollbackDialog(props: { busy: string | null; onRollback: (commit: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<ArchiveItem[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const r = await apiJson<any>("/api/control/archive-list");
      const final: ArchiveItem[] = r?.ok ? r.data : [];
      setList(final);
      setSelected(final[0]?.commit || "");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void load();
  }, [open]);

  const rollback = async () => {
    if (!selected) return;
    await props.onRollback(selected);
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="destructive" disabled={!!props.busy}>
          从 HF Dataset 回滚
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>回滚版本</DialogTitle>
          <DialogDescription>选择一个归档 commit，确认后会覆盖 ~/.openclaw 并重启。</DialogDescription>
        </DialogHeader>
        <div className="mt-4 space-y-3">
          {loading ? (
            <div className="text-sm text-muted-foreground">加载中...</div>
          ) : list.length === 0 ? (
            <div className="text-sm text-muted-foreground">暂无归档</div>
          ) : (
            <div className="space-y-2">
              <div className="text-sm text-muted-foreground">版本列表</div>
              <select
                className="h-10 w-full rounded-md border border-input bg-background/40 px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
              >
                {list.map((i) => (
                  <option key={i.commit} value={i.commit}>
                    {i.at} · {i.commit.slice(0, 7)} · {i.message}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="flex gap-2">
            <Button onClick={rollback} disabled={!selected || !!props.busy}>
              确认回滚
            </Button>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={!!props.busy}>
              取消
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

