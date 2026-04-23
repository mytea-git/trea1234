import { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { setJwt } from "../auth";
import { apiJson } from "../api";
import { cn } from "../../lib/cn";

export function LoginPage() {
  const nav = useNavigate();
  const loc = useLocation();
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const from = useMemo(() => {
    const s: any = loc.state;
    return typeof s?.from === "string" ? s.from : "/agents";
  }, [loc.state]);

  const submit = async () => {
    if (!password.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const r = await apiJson<{ token: string }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ password: password.trim() })
      });
      setJwt(r.token);
      nav(from, { replace: true });
    } catch (e: any) {
      setError("登录失败：Token 不正确或服务未就绪");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex h-full items-center justify-center overflow-hidden px-4">
      <div className="bg-grid pointer-events-none absolute inset-0 opacity-65" />
      <div className="relative w-full max-w-[520px]">
        <div className="mb-6 text-center">
          <div className="font-display text-3xl tracking-tight">OpenClaw 控制台</div>
          <div className="mt-2 text-sm text-muted-foreground">输入 GATEWAY_TOKEN 以获取管理权限（JWT 24h）。</div>
        </div>
        <Card className="border-border/70 bg-card/65">
          <CardHeader>
            <CardTitle>登录</CardTitle>
            <CardDescription>该 Token 只用于换取登录态，不会存储在浏览器里。</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <div className="text-sm text-muted-foreground">GATEWAY_TOKEN</div>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => (e.key === "Enter" ? submit() : null)}
                placeholder="sk-... 或你设置的 token"
              />
            </div>
            {error ? <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div> : null}
            <Button className={cn("w-full", loading ? "opacity-80" : "")} onClick={submit} disabled={loading}>
              {loading ? "登录中..." : "进入控制台"}
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

