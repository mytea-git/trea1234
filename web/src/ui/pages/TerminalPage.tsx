export function TerminalPage() {
  return (
    <div className="h-full w-full">
      <div className="h-full overflow-hidden rounded-xl border border-border bg-black/30">
        <iframe title="Terminal" src="/terminal/" className="h-full w-full border-0" />
      </div>
    </div>
  );
}

