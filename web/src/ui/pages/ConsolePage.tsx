export function ConsolePage() {
  return (
    <div className="h-full w-full">
      <div className="h-full overflow-hidden rounded-xl border border-border bg-black/30">
        <iframe title="OpenClaw Console" src="/openclaw/" className="h-full w-full border-0" />
      </div>
    </div>
  );
}

