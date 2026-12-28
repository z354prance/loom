import { useEffect, useState } from "react";
import { api } from "../api";
import type { SessionArtifact, Task } from "../types";

interface Props {
  open: boolean;
  taskId: string | null;
  canvasJson: string;
  previewUrl: string;
  artifacts?: SessionArtifact[];
  initialTab?: "preview" | "artifacts" | "files" | "git";
  onOpenArtifact?: (artifact: SessionArtifact) => void;
  onPreviewChanged: (updatedTask: Task) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

interface GitSummary {
  is_repo: boolean;
  branch: string;
  branches: string[];
  dirty_files: string[];
  recent_commits: { sha: string; message: string; when: string }[];
  diff: string;
}

export function CanvasPane({
  open,
  taskId,
  canvasJson,
  previewUrl,
  artifacts = [],
  initialTab,
  onOpenArtifact,
  onPreviewChanged,
  onClose,
  onToast
}: Props) {
  const [tab, setTab] = useState<"preview" | "artifacts" | "files" | "git">(initialTab || "preview");
  const [fullscreen, setFullscreen] = useState(false);
  const [files, setFiles] = useState<{ path: string; size: number }[]>([]);
  const [selectedFile, setSelectedFile] = useState<{ path: string; content: string } | null>(null);
  const [loadingFiles, setLoadingFiles] = useState(false);

  const [previewInput, setPreviewInput] = useState("");
  const [previewBusy, setPreviewBusy] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);

  const [git, setGit] = useState<GitSummary | null>(null);
  const [loadingGit, setLoadingGit] = useState(false);
  const [commitMsg, setCommitMsg] = useState("");
  const [newBranch, setNewBranch] = useState("");
  const [gitBusy, setGitBusy] = useState(false);

  useEffect(() => {
    setSelectedFile(null);
    setGit(null);
    setPreviewInput(previewUrl || "");
  }, [taskId, previewUrl]);

  useEffect(() => {
    if (open && initialTab) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || tab !== "files" || !taskId) return;
    setLoadingFiles(true);
    api.listTaskFiles(taskId)
      .then(setFiles)
      .catch(() => setFiles([]))
      .finally(() => setLoadingFiles(false));
  }, [open, tab, taskId, canvasJson]);

  function refreshGit() {
    if (!taskId) return;
    setLoadingGit(true);
    api.getTaskGit(taskId)
      .then(setGit)
      .catch(() => setGit(null))
      .finally(() => setLoadingGit(false));
  }

  useEffect(() => {
    if (!open || tab !== "git" || !taskId) return;
    refreshGit();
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

  async function connectPreview(e: React.FormEvent) {
    e.preventDefault();
    if (!taskId) return;
    const raw = previewInput.trim();
    if (!raw) return;
    setPreviewBusy(true);
    try {
      const isPortOnly = /^\d+$/.test(raw);
      const updated = await api.setTaskPreview(
        taskId,
        isPortOnly ? { port: Number(raw) } : { url: raw }
      );
      onPreviewChanged(updated);
      setIframeKey((k) => k + 1);
      onToast(`Preview connected → ${updated.preview_url}`);
    } catch (err: any) {
      onToast(err.message || "Failed to connect preview");
    } finally {
      setPreviewBusy(false);
    }
  }

  async function clearPreview() {
    if (!taskId) return;
    setPreviewBusy(true);
    try {
      const updated = await api.clearTaskPreview(taskId);
      setPreviewInput("");
      onPreviewChanged(updated);
      onToast("Preview cleared");
    } catch (err: any) {
      onToast(err.message || "Failed to clear preview");
    } finally {
      setPreviewBusy(false);
    }
  }

  const hasLivePreview = Boolean(previewUrl && taskId);

  return (
    <aside
      className={
        fullscreen
          ? "fixed inset-3 z-50 flex flex-col min-h-0"
          : "w-full md:w-[440px] lg:w-[500px] shrink-0 p-2.5 md:pl-0 flex flex-col min-h-0 z-10 md:relative absolute inset-y-0 right-0"
      }
    >
      <div className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--card)] bevel-panel flex flex-col min-h-0 overflow-hidden shadow-2xl">
        <div className="shrink-0 px-3 py-2 border-b border-[var(--border)] flex items-center justify-between gap-2 bg-[var(--background)]/60">
          <div className="flex items-center gap-1 min-w-0">
            <button
              onClick={() => setTab("preview")}
              className={`px-2.5 py-1 rounded-md text-xs font-medium truncate transition-colors ${
                tab === "preview" ? "bg-[var(--card)] border border-[var(--border)] text-[var(--foreground)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              {hasLivePreview ? "Live Preview" : "Preview"}
            </button>
            <button
              onClick={() => setTab("artifacts")}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors shrink-0 ${
                tab === "artifacts" ? "bg-[var(--card)] border border-[var(--border)] text-[var(--foreground)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              Artifacts{artifacts.length > 0 ? ` (${artifacts.length})` : ""}
            </button>
            <button
              onClick={() => setTab("files")}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                tab === "files" ? "bg-[var(--card)] border border-[var(--border)] text-[var(--foreground)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              Files
            </button>
            <button
              onClick={() => setTab("git")}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                tab === "git" ? "bg-[var(--card)] border border-[var(--border)] text-[var(--foreground)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              Git
            </button>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => setFullscreen((v) => !v)}
              title={fullscreen ? "Exit fullscreen" : "Fullscreen Preview"}
              className="p-1.5 rounded-md hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d={fullscreen ? "M9 9L4 4m0 0v5m0-5h5m6 10l5 5m0 0v-5m0 5h-5" : "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"} />
              </svg>
            </button>
            <button onClick={onClose} className="p-1.5 rounded-md hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 text-xs flex flex-col min-h-0">
          {tab === "artifacts" && (
            <div className="space-y-2">
              {artifacts.length === 0 ? (
                <div className="p-4 rounded-lg border border-[var(--border)] bg-[var(--background)] text-[var(--muted-foreground)] text-xs">
                  No artifacts handed off in this session yet.
                </div>
              ) : (
                artifacts.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onOpenArtifact?.(a)}
                    className="w-full text-left p-2.5 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:border-amber-500/50 transition-colors space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--foreground)] truncate">{a.title}</span>
                      <span className="px-1.5 py-0.5 rounded border border-[var(--border)] text-[10px] text-[var(--muted-foreground)] uppercase shrink-0">
                        {a.viewer_kind}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--muted-foreground)]">
                      <span className="truncate font-mono">{a.source_path || a.content_type}</span>
                      <span className="shrink-0 tabular-nums">
                        {a.size_bytes < 1024 ? `${a.size_bytes} B` : `${(a.size_bytes / 1024).toFixed(1)} KB`}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}

          {tab === "preview" && (
            <div className="flex-1 flex flex-col gap-2.5 min-h-0">
              <form onSubmit={connectPreview} className="shrink-0 flex items-center gap-1.5">
                <input
                  type="text"
                  value={previewInput}
                  onChange={(e) => setPreviewInput(e.target.value)}
                  placeholder="Port (e.g. 5173) or http://127.0.0.1:5173"
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] font-mono focus:outline-none focus:border-[var(--primary)]"
                />
                <button
                  type="submit"
                  disabled={previewBusy || !previewInput.trim()}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold disabled:opacity-40 shrink-0"
                >
                  Connect
                </button>
                {hasLivePreview && (
                  <>
                    <button
                      type="button"
                      onClick={() => setIframeKey((k) => k + 1)}
                      title="Reload preview"
                      className="px-2 py-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--secondary)] shrink-0"
                    >
                      ↻
                    </button>
                    <a
                      href={`/preview/${taskId}/`}
                      target="_blank"
                      rel="noreferrer"
                      title="Open preview in new tab"
                      className="px-2 py-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--secondary)] shrink-0"
                    >
                      ↗
                    </a>
                    <button
                      type="button"
                      onClick={clearPreview}
                      title="Clear preview"
                      className="px-2 py-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--error)] shrink-0"
                    >
                      ×
                    </button>
                  </>
                )}
              </form>

              {hasLivePreview ? (
                <div className="flex-1 flex flex-col gap-1.5 min-h-[400px]">
                  <div className="text-[11px] font-mono text-[var(--muted-foreground)] truncate">
                    Proxying /preview/{taskId}/ → {previewUrl}
                  </div>
                  <iframe
                    key={iframeKey}
                    src={`/preview/${taskId}/`}
                    title="Live App Preview"
                    className="flex-1 w-full min-h-[420px] rounded-lg border border-[var(--border)] bg-white"
                  />
                </div>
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
                <iframe title={data.title || "Preview"} srcDoc={data.content || ""} sandbox="allow-scripts" className="w-full flex-1 min-h-[360px] rounded-lg border border-[var(--border)] bg-white" />
              ) : data.content ? (
                <pre className="p-3 rounded-lg border border-[var(--border)] bg-[var(--background)] font-mono overflow-x-auto whitespace-pre-wrap">{data.content}</pre>
              ) : (
                <div className="flex-1 flex items-center justify-center text-center text-[var(--muted-foreground)] p-6 leading-relaxed">
                  Enter a dev-server port (like 5173 or 3000) or full URL above to load a live authenticated /preview/{taskId}/ view next to your chat.
                </div>
              )}
            </div>
          )}

          {tab === "files" && (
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
              <div className="flex-1 flex items-center justify-center text-center text-[var(--muted-foreground)] p-6">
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
          )}

          {tab === "git" && (
            loadingGit && !git ? (
              <div className="py-8 text-center text-[var(--muted-foreground)]">Loading git status...</div>
            ) : !git || !git.is_repo ? (
              <div className="flex-1 flex items-center justify-center text-center text-[var(--muted-foreground)] p-6 leading-relaxed">
                This task is a scratchpad without a Git repository. Create a Project to enable Git branches, diffs, and commits.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--background)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--muted-foreground)]">Branch</span>
                    <select
                      value={git.branch}
                      disabled={gitBusy}
                      onChange={async (e) => {
                        if (!taskId) return;
                        setGitBusy(true);
                        try {
                          await api.gitCheckout(taskId, e.target.value, false);
                          onToast(`Switched to ${e.target.value}`);
                          refreshGit();
                        } catch (err: any) {
                          onToast(err.message || "Checkout failed");
                        } finally {
                          setGitBusy(false);
                        }
                      }}
                      className="px-2 py-1 rounded-md border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                    >
                      {git.branches.map((b) => (
                        <option key={b} value={b}>{b}</option>
                      ))}
                    </select>
                  </div>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!taskId || !newBranch.trim()) return;
                      setGitBusy(true);
                      try {
                        await api.gitCheckout(taskId, newBranch.trim(), true);
                        setNewBranch("");
                        onToast("Branch created");
                        refreshGit();
                      } catch (err: any) {
                        onToast(err.message || "Could not create branch");
                      } finally {
                        setGitBusy(false);
                      }
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={newBranch}
                      onChange={(e) => setNewBranch(e.target.value)}
                      placeholder="New branch name..."
                      className="flex-1 px-2 py-1 rounded-md border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                    />
                    <button
                      type="submit"
                      disabled={gitBusy || !newBranch.trim()}
                      className="px-2.5 py-1 rounded-md border border-[var(--border)] hover:bg-[var(--secondary)] font-medium disabled:opacity-40"
                    >
                      Create
                    </button>
                  </form>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!taskId || !commitMsg.trim()) return;
                    setGitBusy(true);
                    try {
                      await api.gitCommit(taskId, commitMsg.trim());
                      setCommitMsg("");
                      onToast("Changes committed");
                      refreshGit();
                    } catch (err: any) {
                      onToast(err.message || "Commit failed");
                    } finally {
                      setGitBusy(false);
                    }
                  }}
                  className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--background)] space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--muted-foreground)]">
                      Changed Files ({git.dirty_files.length})
                    </span>
                    <button type="button" onClick={refreshGit} className="text-[var(--muted-foreground)] hover:text-[var(--foreground)]">
                      Refresh
                    </button>
                  </div>
                  {git.dirty_files.length > 0 ? (
                    <div className="space-y-0.5 font-mono text-[11px] max-h-28 overflow-y-auto">
                      {git.dirty_files.map((line, i) => (
                        <div key={i} className="truncate text-[var(--warning)]">{line}</div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[var(--muted-foreground)]">Working tree clean</div>
                  )}
                  <div className="flex items-center gap-1.5 pt-1">
                    <input
                      type="text"
                      value={commitMsg}
                      onChange={(e) => setCommitMsg(e.target.value)}
                      placeholder="Commit message..."
                      className="flex-1 px-2 py-1 rounded-md border border-[var(--border)] bg-[var(--card)] focus:outline-none focus:border-[var(--primary)]"
                    />
                    <button
                      type="submit"
                      disabled={gitBusy || !commitMsg.trim()}
                      className="px-2.5 py-1 rounded-md bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold disabled:opacity-40"
                    >
                      Commit
                    </button>
                  </div>
                </form>

                {git.diff && (
                  <div className="space-y-1">
                    <div className="font-semibold text-[var(--muted-foreground)]">Working Diff</div>
                    <pre className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--background)] font-mono text-[11px] overflow-x-auto max-h-48 leading-relaxed">
                      {git.diff}
                    </pre>
                  </div>
                )}

                {git.recent_commits.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-semibold text-[var(--muted-foreground)]">Recent Commits</div>
                    <div className="space-y-1">
                      {git.recent_commits.map((c) => (
                        <div key={c.sha} className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] flex items-center justify-between gap-2">
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="font-mono text-[var(--primary)] shrink-0">{c.sha}</span>
                            <span className="truncate">{c.message}</span>
                          </div>
                          <span className="text-[var(--muted-foreground)] shrink-0">{c.when}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )
          )}
        </div>
      </div>
    </aside>
  );
}
