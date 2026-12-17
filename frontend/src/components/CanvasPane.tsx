interface Props {
  open: boolean;
  canvasJson: string;
  onClose: () => void;
}

export function CanvasPane({ open, canvasJson, onClose }: Props) {
  if (!open) return null;

  let data: any = { type: "none" };
  try {
    data = JSON.parse(canvasJson || '{"type":"none"}');
  } catch {
    data = { type: "none" };
  }

  return (
    <aside className="w-full md:w-[430px] lg:w-[470px] shrink-0 p-2.5 md:pl-0 flex flex-col min-h-0 z-10 md:relative absolute inset-y-0 right-0">
      <div className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--card)] bevel-panel flex flex-col min-h-0 overflow-hidden">
        <div className="shrink-0 px-3 py-2 border-b border-[var(--border)] flex items-center justify-between gap-2 bg-[var(--background)]/60">
          <span className="text-xs font-medium truncate">
            {data.type === "code"
              ? data.path || "Workspace Diff"
              : data.type === "terminal"
              ? `Terminal · ${data.command || ""}`
              : data.type === "image"
              ? "Generated Image"
              : data.title || "Canvas"}
          </span>
          <button onClick={onClose} className="p-1.5 rounded-md hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 text-xs">
          {data.type === "image" && data.file ? (
            <div className="space-y-2.5">
              <img src={`/api/media/${data.file}`} alt={data.prompt || "Generated"} className="w-full rounded-lg border border-[var(--border)]" />
              {data.prompt && <p className="text-[var(--muted-foreground)]">{data.prompt}</p>}
            </div>
          ) : data.type === "code" ? (
            <pre className="p-3 rounded-lg border border-[var(--border)] bg-[var(--background)] font-mono text-xs overflow-x-auto leading-relaxed">
              {data.diff || "File updated in workspace."}
            </pre>
          ) : data.type === "terminal" ? (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3 font-mono space-y-1.5">
              <div className="text-[var(--muted-foreground)]">$ {data.command}</div>
              <pre className="overflow-x-auto leading-relaxed whitespace-pre-wrap">{data.output}</pre>
            </div>
          ) : data.type === "html" ? (
            <iframe title={data.title || "Preview"} srcDoc={data.content || ""} sandbox="allow-scripts" className="w-full h-full min-h-[360px] rounded-lg border border-[var(--border)] bg-white" />
          ) : data.content ? (
            <pre className="p-3 rounded-lg border border-[var(--border)] bg-[var(--background)] font-mono overflow-x-auto whitespace-pre-wrap">{data.content}</pre>
          ) : (
            <div className="h-full flex items-center justify-center text-center text-[var(--muted-foreground)] p-6 leading-relaxed">
              Code diffs, terminal output, live previews, and generated images appear here automatically.
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
