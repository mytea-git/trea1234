import React from "react";
import { Button } from "../components/ui/button";

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; onReset?: () => void },
  { hasError: boolean; error?: unknown }
> {
  state = { hasError: false as boolean, error: undefined as unknown };

  static getDerivedStateFromError(error: unknown) {
    return { hasError: true, error };
  }

  componentDidCatch() {}

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex h-full items-center justify-center">
        <div className="w-full max-w-[640px] rounded-xl border border-border bg-black/30 p-6">
          <div className="text-lg font-semibold tracking-tight">页面出错</div>
          <div className="mt-2 text-sm text-muted-foreground">可以尝试刷新页面或返回首页。</div>
          <pre className="mt-4 max-h-52 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-black/40 p-3 text-xs text-muted-foreground">
            {String((this.state.error as any)?.stack || this.state.error || "")}
          </pre>
          <div className="mt-4 flex gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                this.setState({ hasError: false, error: undefined });
                this.props.onReset?.();
              }}
            >
              重试
            </Button>
            <Button variant="ghost" onClick={() => (location.href = "/")}>
              回到首页
            </Button>
          </div>
        </div>
      </div>
    );
  }
}

