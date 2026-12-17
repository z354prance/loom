import { useEffect, useState } from "react";
import { api } from "../api";

interface Props {
  open: boolean;
  taskId: string | null;
  canvasJson: string;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function CanvasPane({ open, taskId, canvasJson, onClose, onToast }: Props) {
  const [tab, setTab] = useState<"preview" | "files">("preview");
  const [files, setFiles] = useState<{ path: string; size: number }[]>([]);
  const [selectedFile, setSelectedFile] = useState<{ path: string; content: string } | null>(null);
  const [loadingFiles, setLoadingFiles] = useState(false);

  useEffect(() => {
    setSelectedFile(null);
  }, [taskId]);

  useEffect(() => {
    if (!open || tab !== "files" || !taskId) return;
    setLoadingFiles(true);
    api.listTaskFiles(taskId)
      .then(setFiles)
      .catch(() => setFiles([]))
      .finally(() => setLoadingFiles(false));
  }, [open, tab, taskId, canvasJson]);

  if (!open) return null;

  let data: any = { type: "none" };
  try {
    data = JSON.parse(canvasJson || '{"type":"none"}');
  } catch {
    data = { type: "none" };
  }

  async function openFile(path: string) {
    if (!taskId) return;
    try {
      const res = await api.readTaskFile(taskId, path);
      setSelectedFile(res);
    } catch (err: any) {
      onToast(err.message || "Could not read file");
    }
  }

  const previewTitle =
    data.type === "code"
      ? data.path || "Workspace Diff"
      : data.type === "terminal"
      ? `Terminal · ${data.command || ""}`
      : data.type === "image"
      ? "Generated Image"
      : data.title || "Preview";

  return (
    <aside className="w-full md:w-[430px] lg:w-[470px] shrink-0 p-2.5 md:pl-0 flex flex-col min-h-0 z-10 md:relative absolute inset-y-0 right-0">
      <div className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--card)] bevel-panel flex flex-col min-h-0 overflow-hidden">
        <div className="shrink-0 px-3 py-2 border-b border-[var(--border)] flex items-center justify-between gap-2 bg-[var(--background)]/60">
          <div className="flex items-center gap-1 min-w-0">
            <button
              onClick={() => setTab("preview")}
              className={`px-2.5 py-1 rounded-md text-xs font-medium truncate transition-colors ${
                tab === "preview" ? "bg-[var(--card)] border border-[var(--border)] text-[var(--foreground)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              {previewTitle}
            </button>
            <button
              onClick={() => setTab("files")}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                tab === "files" ? "bg-[var(--card)] border border-[var(--border)] text-[var(--foreground)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              Files
            </button>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] shrink-0">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 text-xs">
          {tab === "files" ? (
            selectedFile ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    onClick={() => setSelectedFile(null)}
                    className="px-2 py-1 rounded-md border border-[var(--border)] hover:bg-[var(--secondary)] font-medium"
                  >
                    ← Back
                  </button>
                  <span className="font-mono truncate text-[var(--muted-foreground)]">{selectedFile.path}</span>
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(selectedFile.content);
                      onToast("File copied");
                    }}
                    className="px-2 py-1 rounded-md border border-[var(--border)] hover:bg-[var(--secondary)] font-medium"
                  >
                    Copy
                  </button>
                </div>
                <pre className="p-3 rounded-lg border border-[var(--border)] bg-[var(--background)] font-mono overflow-x-auto leading-relaxed whitespace-pre">
                  {selectedFile.content}
                </pre>
              </div>
            ) : loadingFiles ? (
              <div className="py-8 text-center text-[var(--muted-foreground)]">Loading workspace files...</div>
            ) : files.length === 0 ? (
              <div className="h-full flex items-center justify-center text-center text-[var(--muted-foreground)] p-6">
                No files in this task workspace yet.
              </div>
            ) : (
              <div className="space-y-1 font-mono">
                {files.map((f) => (
                  <button
                    key={f.path}
                    onClick={() => openFile(f.path)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)] flex items-center justify-between gap-2 text-left transition-colors"
                  >
                    <span className="truncate text-[var(--foreground)]">{f.path}</span>
                    <span className="text-[var(--muted-foreground)] shrink-0">{f.size} B</span>
                  </button>
                ))}
              </div>
            )
          ) : data.type === "image" && data.file ? (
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
              Code diffs, terminal output, live previews, and generated images appear here automatically. Switch to Files anytime to browse the workspace.
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
