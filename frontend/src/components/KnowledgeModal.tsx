import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { HindsightBank, HindsightMemoryItem, ObsidianFileItem } from "../types";
import { MarkdownContent } from "./MarkdownContent";

interface Props {
  tab: "obsidian" | "hindsight" | null;
  onChangeTab: (tab: "obsidian" | "hindsight") => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

function formatShortDate(val?: unknown): string {
  if (!val) return "";
  const iso = String(val);
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
    const diffMs = Date.now() - d.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return "just now";
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 14) return `${diffDay}d ago`;
    return d.toISOString().slice(0, 10);
  } catch {
    return iso.slice(0, 10);
  }
}

export function KnowledgeModal({ tab, onChangeTab, onClose, onToast }: Props) {
  // Obsidian state
  const [vaultName, setVaultName] = useState("vault");
  const [vaultPath, setVaultPath] = useState("");
  const [vaultExists, setVaultExists] = useState(true);
  const [obsQuery, setObsQuery] = useState("");
  const [obsFiles, setObsFiles] = useState<ObsidianFileItem[]>([]);
  const [obsLoading, setObsLoading] = useState(false);
  const [obsError, setObsError] = useState("");
  const [activePath, setActivePath] = useState<string | null>(null);
  const [noteContent, setNoteContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [noteLoading, setNoteLoading] = useState(false);
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteMode, setNoteMode] = useState<"preview" | "edit">("preview");
  const [creatingNote, setCreatingNote] = useState(false);
  const [newNotePath, setNewNotePath] = useState("");

  // Hindsight state
  const [banks, setBanks] = useState<HindsightBank[]>([{ id: "personal", name: "personal" }]);
  const [activeBank, setActiveBank] = useState("personal");
  const [hsMode, setHsMode] = useState<"browse" | "recall">("browse");
  const [hsType, setHsType] = useState<"all" | "world" | "experience" | "observation">("all");
  const [hsQuery, setHsQuery] = useState("");
  const [hsItems, setHsItems] = useState<HindsightMemoryItem[]>([]);
  const [hsTotal, setHsTotal] = useState<number | null>(null);
  const [hsOffset, setHsOffset] = useState(0);
  const [hsLoading, setHsLoading] = useState(false);
  const [hsError, setHsError] = useState("");
  const [retainOpen, setRetainOpen] = useState(false);
  const [retainText, setRetainText] = useState("");
  const [retainCtx, setRetainCtx] = useState("loom-manual");
  const [retaining, setRetaining] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const hsLimit = 50;
  const dirty = noteContent !== savedContent;

  const loadObsidianFiles = useCallback(async (q = "") => {
    setObsLoading(true);
    setObsError("");
    try {
      const res = await api.listObsidianFiles(q);
      setVaultName(res.vault_name || "vault");
      setVaultPath(res.vault_path || "");
      setVaultExists(res.exists);
      setObsFiles(res.files || []);
    } catch (err: any) {
      setObsError(err.message || "Failed to load Obsidian vault");
    } finally {
      setObsLoading(false);
    }
  }, []);

  const openNote = useCallback(async (path: string, initialMode: "preview" | "edit" = "preview") => {
    setActivePath(path);
    setNoteMode(initialMode);
    setNoteLoading(true);
    setObsError("");
    try {
      const res = await api.readObsidianFile(path);
      setNoteContent(res.content);
      setSavedContent(res.content);
    } catch (err: any) {
      setNoteContent("");
      setSavedContent("");
      onToast(err.message || "Failed to open note");
    } finally {
      setNoteLoading(false);
    }
  }, [onToast]);

  const saveNote = useCallback(async () => {
    if (!activePath || !dirty) return;
    setNoteSaving(true);
    try {
      await api.saveObsidianFile(activePath, noteContent);
      setSavedContent(noteContent);
      onToast(`Saved ${activePath}`);
      loadObsidianFiles(obsQuery);
    } catch (err: any) {
      onToast(err.message || "Failed to save note");
    } finally {
      setNoteSaving(false);
    }
  }, [activePath, dirty, noteContent, obsQuery, loadObsidianFiles, onToast]);

  const handleCreateNote = async () => {
    let p = newNotePath.trim().replace(/^\/+/, "");
    if (!p) return;
    if (!p.includes(".")) p += ".md";
    const starter = `# ${p.split("/").pop()?.replace(/\.[^.]+$/, "") || "Note"}\n\n`;
    setNoteSaving(true);
    try {
      await api.saveObsidianFile(p, starter);
      setCreatingNote(false);
      setNewNotePath("");
      await loadObsidianFiles(obsQuery);
      setActivePath(p);
      setNoteContent(starter);
      setSavedContent(starter);
      setNoteMode("edit");
      onToast(`Created ${p}`);
    } catch (err: any) {
      onToast(err.message || "Failed to create note");
    } finally {
      setNoteSaving(false);
    }
  };

  const loadHindsightBanks = useCallback(async () => {
    try {
      const res = await api.listHindsightBanks();
      const list = res.banks || [];
      if (list.length > 0) {
        setBanks(list);
        setActiveBank((prev) => (list.some((b) => b.id === prev) ? prev : list[0].id));
      }
    } catch (err: any) {
      setHsError(err.message || "Hindsight unreachable");
    }
  }, []);

  const loadHindsightBrowse = useCallback(
    async (bank: string, q: string, type: string, offset = 0, append = false) => {
      setHsLoading(true);
      setHsError("");
      try {
        const res = await api.listHindsightMemories({ bank, q, type, limit: hsLimit, offset });
        const incoming = Array.isArray(res.items) ? res.items : [];
        setHsItems((prev) => (append ? [...prev, ...incoming] : incoming));
        setHsTotal(res.total);
        setHsOffset(offset);
      } catch (err: any) {
        setHsError(err.message || "Failed to load memories");
        if (!append) setHsItems([]);
      } finally {
        setHsLoading(false);
      }
    },
    []
  );

  const runHindsightRecall = useCallback(async (bank: string, query: string) => {
    const q = query.trim();
    if (!q) {
      setHsMode("browse");
      return loadHindsightBrowse(bank, "", "all", 0, false);
    }
    setHsLoading(true);
    setHsError("");
    try {
      const res = await api.recallHindsight(bank, q);
      const incoming = Array.isArray(res.items) ? res.items : [];
      setHsItems(incoming);
      setHsTotal(incoming.length);
      setHsOffset(0);
    } catch (err: any) {
      setHsError(err.message || "Recall failed");
      setHsItems([]);
    } finally {
      setHsLoading(false);
    }
  }, [loadHindsightBrowse]);

  const handleRetain = async () => {
    const content = retainText.trim();
    if (!content) return;
    setRetaining(true);
    try {
      await api.retainHindsight(activeBank, content, retainCtx.trim() || "loom-manual");
      setRetainText("");
      setRetainOpen(false);
      onToast("Memory retained in Hindsight");
      if (hsMode === "browse") {
        await loadHindsightBrowse(activeBank, hsQuery, hsType, 0, false);
      }
    } catch (err: any) {
      onToast(err.message || "Failed to retain memory");
    } finally {
      setRetaining(false);
    }
  };

  const handleDeleteMemory = async (id: string) => {
    try {
      await api.deleteHindsightMemory(activeBank, id);
      setHsItems((prev) => prev.filter((item) => item.id !== id));
      setConfirmDeleteId(null);
      onToast("Memory deleted");
    } catch (err: any) {
      onToast(err.message || "Failed to delete memory");
    }
  };

  // Load initial data when modal opens / switches tabs
  useEffect(() => {
    if (!tab) return;
    if (tab === "obsidian") {
      loadObsidianFiles(obsQuery);
    } else {
      loadHindsightBanks();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // Refresh Hindsight list when bank/type/mode changes
  useEffect(() => {
    if (tab !== "hindsight") return;
    if (hsMode === "browse") {
      loadHindsightBrowse(activeBank, hsQuery, hsType, 0, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, activeBank, hsType, hsMode]);

  // Debounced Obsidian search
  useEffect(() => {
    if (tab !== "obsidian") return;
    const t = window.setTimeout(() => {
      loadObsidianFiles(obsQuery);
    }, 220);
    return () => window.clearTimeout(t);
  }, [tab, obsQuery, loadObsidianFiles]);

  // Keyboard shortcuts: Escape to close, Cmd/Ctrl+S to save note
  useEffect(() => {
    if (!tab) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (tab === "obsidian" && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveNote();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab, onClose, saveNote]);

  if (!tab) return null;

  const obsidianAppHref =
    activePath && vaultName
      ? `obsidian://open?vault=${encodeURIComponent(vaultName)}&file=${encodeURIComponent(activePath)}`
      : `obsidian://open?vault=${encodeURIComponent(vaultName || "vault")}`;

  const canLoadMore = hsMode === "browse" && hsItems.length > 0 && hsItems.length % hsLimit === 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl h-[88vh] bg-[#050505] border border-[#1f1f1f] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Tab Header */}
        <div className="px-3 sm:px-4 py-2 border-b border-[#1f1f1f] flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => onChangeTab("obsidian")}
              className={`px-2.5 py-1 border transition-colors ${
                tab === "obsidian"
                  ? "border-violet-500/60 bg-violet-500/15 text-violet-300"
                  : "border-transparent text-[#737373] hover:text-[#e5e5e5]"
              }`}
            >
              [obsidian]
            </button>
            <button
              onClick={() => onChangeTab("hindsight")}
              className={`px-2.5 py-1 border transition-colors ${
                tab === "hindsight"
                  ? "border-cyan-500/60 bg-cyan-500/15 text-cyan-300"
                  : "border-transparent text-[#737373] hover:text-[#e5e5e5]"
              }`}
            >
              [hindsight]
            </button>
          </div>

          <div className="flex items-center gap-3">
            {tab === "obsidian" && vaultPath && (
              <span className="hidden sm:inline text-[11px] text-[#525252] truncate max-w-xs">
                {vaultPath}
              </span>
            )}
            <button
              onClick={onClose}
              className="text-[#737373] hover:text-white transition-colors"
            >
              [esc]
            </button>
          </div>
        </div>

        {/* Obsidian Vault Explorer */}
        {tab === "obsidian" && (
          <div className="flex-1 flex min-h-0 overflow-hidden">
            {/* Left file list */}
            <div
              className={`${
                activePath ? "hidden md:flex" : "flex"
              } w-full md:w-72 shrink-0 border-r border-[#1f1f1f] flex-col min-h-0 bg-[#040404]`}
            >
              <div className="p-2 border-b border-[#1f1f1f] space-y-2">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={obsQuery}
                    onChange={(e) => setObsQuery(e.target.value)}
                    placeholder="search notes..."
                    className="flex-1 min-w-0 bg-[#0a0a0a] border border-[#1f1f1f] px-2 py-1 text-xs text-[#e5e5e5] placeholder-[#525252] focus:outline-none focus:border-violet-500/60"
                  />
                  <button
                    onClick={() => setCreatingNote((v) => !v)}
                    title="New note"
                    className="px-2 py-1 border border-[#1f1f1f] text-[11px] text-violet-300 hover:bg-violet-500/10"
                  >
                    +new
                  </button>
                  <button
                    onClick={() => loadObsidianFiles(obsQuery)}
                    title="Refresh vault"
                    className="px-1.5 py-1 border border-[#1f1f1f] text-[11px] text-[#737373] hover:text-white"
                  >
                    ↻
                  </button>
                </div>

                {creatingNote && (
                  <div className="flex items-center gap-1">
                    <input
                      autoFocus
                      type="text"
                      value={newNotePath}
                      onChange={(e) => setNewNotePath(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleCreateNote();
                        if (e.key === "Escape") setCreatingNote(false);
                      }}
                      placeholder="notes/idea.md"
                      className="flex-1 min-w-0 bg-[#0a0a0a] border border-violet-500/40 px-2 py-1 text-xs text-[#e5e5e5] placeholder-[#525252] focus:outline-none"
                    />
                    <button
                      onClick={handleCreateNote}
                      disabled={noteSaving || !newNotePath.trim()}
                      className="px-2 py-1 border border-violet-500/60 bg-violet-500/15 text-[11px] text-violet-200 disabled:opacity-40"
                    >
                      ok
                    </button>
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto min-h-0">
                {obsError && (
                  <div className="p-3 text-xs text-rose-400">{obsError}</div>
                )}
                {!obsError && !vaultExists && (
                  <div className="p-3 text-xs text-amber-400 leading-relaxed">
                    Vault path not found on server ({vaultPath || "unset"}). Update it in{" "}
                    <span className="text-[#e5e5e5]">[config]</span>.
                  </div>
                )}
                {!obsError && vaultExists && obsLoading && obsFiles.length === 0 && (
                  <div className="p-3 text-xs text-[#525252]">loading vault...</div>
                )}
                {!obsError && vaultExists && !obsLoading && obsFiles.length === 0 && (
                  <div className="p-3 text-xs text-[#525252]">no matching files</div>
                )}

                {obsFiles.map((f) => {
                  const selected = activePath === f.path;
                  return (
                    <button
                      key={f.path}
                      onClick={() => {
                        if (f.ext === ".md" || f.ext === ".txt" || f.ext === ".csv" || f.ext === ".json" || f.ext === ".yaml" || f.ext === ".yml" || f.ext === ".log") {
                          openNote(f.path, "preview");
                        } else {
                          onToast(`Binary file (${f.ext}) — open in Obsidian app`);
                        }
                      }}
                      className={`w-full text-left px-3 py-2 border-b border-[#141414] transition-colors ${
                        selected
                          ? "bg-violet-500/10 border-l-2 border-l-violet-400 text-white"
                          : "border-l-2 border-l-transparent text-[#a3a3a3] hover:bg-white/[0.03] hover:text-[#e5e5e5]"
                      }`}
                    >
                      <div className="text-xs truncate">{f.name}</div>
                      <div className="flex items-center justify-between gap-2 text-[10px] text-[#525252] mt-0.5">
                        <span className="truncate">{f.folder || "/"}</span>
                        <span className="shrink-0 tabular-nums">
                          {formatSize(f.size)} · {formatShortDate(f.modified_at)}
                        </span>
                      </div>
                      {f.snippet && (
                        <div className="text-[10px] text-violet-300/70 truncate mt-0.5">
                          {f.snippet}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right note viewer/editor */}
            <div
              className={`${
                activePath ? "flex" : "hidden md:flex"
              } flex-1 flex-col min-w-0 min-h-0 bg-[#000000]`}
            >
              {!activePath ? (
                <div className="flex-1 flex items-center justify-center p-6 text-xs text-[#525252]">
                  select a note from the vault to view or edit
                </div>
              ) : (
                <>
                  <div className="px-3 py-2 border-b border-[#1f1f1f] flex flex-wrap items-center justify-between gap-2 text-xs bg-[#050505] shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        onClick={() => setActivePath(null)}
                        className="md:hidden text-[#737373] hover:text-white shrink-0"
                      >
                        [← files]
                      </button>
                      <span className="text-violet-300 truncate">{activePath}</span>
                      {dirty && <span className="text-amber-400 shrink-0">●</span>}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => setNoteMode("preview")}
                        className={`px-2 py-0.5 border text-[11px] ${
                          noteMode === "preview"
                            ? "border-violet-500/60 bg-violet-500/15 text-violet-200"
                            : "border-[#1f1f1f] text-[#737373] hover:text-white"
                        }`}
                      >
                        preview
                      </button>
                      <button
                        onClick={() => setNoteMode("edit")}
                        className={`px-2 py-0.5 border text-[11px] ${
                          noteMode === "edit"
                            ? "border-violet-500/60 bg-violet-500/15 text-violet-200"
                            : "border-[#1f1f1f] text-[#737373] hover:text-white"
                        }`}
                      >
                        edit
                      </button>
                      <button
                        onClick={saveNote}
                        disabled={!dirty || noteSaving}
                        className="px-2 py-0.5 border border-emerald-500/50 bg-emerald-500/10 text-emerald-300 text-[11px] disabled:opacity-35"
                      >
                        {noteSaving ? "saving..." : "save"}
                      </button>
                      <a
                        href={obsidianAppHref}
                        className="px-2 py-0.5 border border-[#1f1f1f] text-[#737373] hover:text-white text-[11px]"
                        title="Open in native Obsidian app"
                      >
                        open app
                      </a>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto min-h-0">
                    {noteLoading ? (
                      <div className="p-4 text-xs text-[#525252]">reading note...</div>
                    ) : noteMode === "edit" ? (
                      <textarea
                        value={noteContent}
                        onChange={(e) => setNoteContent(e.target.value)}
                        className="w-full h-full min-h-[300px] bg-[#000000] text-xs text-[#e5e5e5] p-4 focus:outline-none resize-none leading-relaxed font-mono"
                      />
                    ) : (
                      <div className="p-4 sm:p-6 max-w-3xl text-xs leading-relaxed text-[#e5e5e5]">
                        <MarkdownContent content={noteContent || "*Empty note*"} />
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Hindsight Memory Explorer */}
        {tab === "hindsight" && (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#000000]">
            {/* Toolbar */}
            <div className="p-2.5 sm:p-3 border-b border-[#1f1f1f] bg-[#050505] space-y-2 shrink-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={activeBank}
                  onChange={(e) => setActiveBank(e.target.value)}
                  className="bg-[#0a0a0a] border border-[#1f1f1f] px-2 py-1 text-xs text-cyan-300 focus:outline-none focus:border-cyan-500/60"
                >
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      bank: {b.name}
                    </option>
                  ))}
                </select>

                <div className="flex items-center border border-[#1f1f1f]">
                  <button
                    onClick={() => setHsMode("browse")}
                    className={`px-2 py-1 text-[11px] ${
                      hsMode === "browse"
                        ? "bg-cyan-500/15 text-cyan-300"
                        : "text-[#737373] hover:text-white"
                    }`}
                  >
                    browse
                  </button>
                  <button
                    onClick={() => setHsMode("recall")}
                    className={`px-2 py-1 text-[11px] border-l border-[#1f1f1f] ${
                      hsMode === "recall"
                        ? "bg-cyan-500/15 text-cyan-300"
                        : "text-[#737373] hover:text-white"
                    }`}
                  >
                    recall
                  </button>
                </div>

                <input
                  type="text"
                  value={hsQuery}
                  onChange={(e) => setHsQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      if (hsMode === "recall") {
                        runHindsightRecall(activeBank, hsQuery);
                      } else {
                        loadHindsightBrowse(activeBank, hsQuery, hsType, 0, false);
                      }
                    }
                  }}
                  placeholder={
                    hsMode === "recall"
                      ? "semantic recall query... (enter)"
                      : "filter memories... (enter)"
                  }
                  className="flex-1 min-w-[160px] bg-[#0a0a0a] border border-[#1f1f1f] px-2.5 py-1 text-xs text-[#e5e5e5] placeholder-[#525252] focus:outline-none focus:border-cyan-500/60"
                />

                <button
                  onClick={() =>
                    hsMode === "recall"
                      ? runHindsightRecall(activeBank, hsQuery)
                      : loadHindsightBrowse(activeBank, hsQuery, hsType, 0, false)
                  }
                  className="px-2 py-1 border border-cyan-500/50 bg-cyan-500/10 text-cyan-300 text-[11px] hover:bg-cyan-500/20"
                >
                  {hsMode === "recall" ? "recall" : "go"}
                </button>

                <button
                  onClick={() => setRetainOpen((v) => !v)}
                  className="px-2 py-1 border border-[#1f1f1f] text-[11px] text-cyan-300 hover:bg-cyan-500/10"
                >
                  +retain
                </button>

                <button
                  onClick={() =>
                    hsMode === "recall"
                      ? runHindsightRecall(activeBank, hsQuery)
                      : loadHindsightBrowse(activeBank, hsQuery, hsType, 0, false)
                  }
                  title="Refresh memories"
                  className="px-1.5 py-1 border border-[#1f1f1f] text-[11px] text-[#737373] hover:text-white"
                >
                  ↻
                </button>
              </div>

              {hsMode === "browse" && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1">
                    {(["all", "world", "experience", "observation"] as const).map((t) => (
                      <button
                        key={t}
                        onClick={() => setHsType(t)}
                        className={`px-2 py-0.5 border transition-colors ${
                          hsType === t
                            ? "border-cyan-500/50 bg-cyan-500/15 text-cyan-200"
                            : "border-[#1f1f1f] text-[#737373] hover:text-white"
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  <span className="text-[#525252] tabular-nums">
                    {hsItems.length} shown{hsTotal != null ? ` · ${hsTotal} total` : ""}
                  </span>
                </div>
              )}

              {retainOpen && (
                <div className="p-2.5 border border-cyan-500/40 bg-[#040a0c] space-y-2 text-xs">
                  <textarea
                    autoFocus
                    rows={3}
                    value={retainText}
                    onChange={(e) => setRetainText(e.target.value)}
                    placeholder="Add a durable fact, decision, or preference to Hindsight..."
                    className="w-full bg-[#000000] border border-[#1f1f1f] p-2 text-xs text-[#e5e5e5] placeholder-[#525252] focus:outline-none focus:border-cyan-500/60 resize-none"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={retainCtx}
                      onChange={(e) => setRetainCtx(e.target.value)}
                      placeholder="context label"
                      className="w-44 bg-[#000000] border border-[#1f1f1f] px-2 py-1 text-[11px] text-[#a3a3a3] focus:outline-none"
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => setRetainOpen(false)}
                        className="px-2 py-1 border border-[#1f1f1f] text-[11px] text-[#737373] hover:text-white"
                      >
                        cancel
                      </button>
                      <button
                        onClick={handleRetain}
                        disabled={retaining || !retainText.trim()}
                        className="px-2.5 py-1 border border-cyan-500/60 bg-cyan-500/15 text-[11px] text-cyan-200 disabled:opacity-40"
                      >
                        {retaining ? "saving..." : "save memory"}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Memories List */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2 min-h-0">
              {hsError && (
                <div className="p-3 border border-rose-500/30 bg-rose-500/10 text-xs text-rose-300">
                  {hsError}
                </div>
              )}
              {!hsError && hsLoading && hsItems.length === 0 && (
                <div className="text-xs text-[#525252]">loading memories...</div>
              )}
              {!hsError && !hsLoading && hsItems.length === 0 && (
                <div className="text-xs text-[#525252]">
                  {hsMode === "recall"
                    ? "Enter a query and press Enter to semantically recall memories."
                    : "No memories found in this bank."}
                </div>
              )}

              {hsItems.map((m, idx) => {
                const rawText = m.text ?? m.content ?? "";
                const text = typeof rawText === "string" ? rawText : String(rawText);
                const rawKind = m.fact_type || m.type || "fact";
                const kind = (typeof rawKind === "string" ? rawKind : String(rawKind)).toLowerCase();
                const badgeClass =
                  kind === "experience"
                    ? "border-cyan-500/40 bg-cyan-500/10 text-cyan-300"
                    : kind === "observation"
                    ? "border-violet-500/40 bg-violet-500/10 text-violet-300"
                    : "border-amber-500/40 bg-amber-500/10 text-amber-300";
                const when = m.occurred_at || m.created_at || m.updated_at || m.edited_at;
                const contextStr =
                  typeof m.context === "string"
                    ? m.context
                    : m.context != null
                    ? JSON.stringify(m.context)
                    : "";
                const rawEntities: unknown = m.entities;
                const entitiesList: string[] = Array.isArray(rawEntities)
                  ? rawEntities
                      .map((e: unknown) =>
                        typeof e === "string"
                          ? e.trim()
                          : e && typeof e === "object"
                          ? String((e as { name?: unknown; text?: unknown }).name || (e as { text?: unknown }).text || "").trim()
                          : ""
                      )
                      .filter(Boolean)
                  : typeof rawEntities === "string"
                  ? rawEntities.split(",").map((e) => e.trim()).filter(Boolean)
                  : [];
                const entities = Array.from(new Set(entitiesList));
                const id = m.id ? String(m.id) : `mem-${idx}`;

                return (
                  <div
                    key={`${id}-${idx}`}
                    className="p-3 border border-[#1f1f1f] bg-[#070707] hover:border-[#2a2a2a] transition-colors space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`px-1.5 py-0.5 border uppercase tracking-wider ${badgeClass}`}>
                          {kind}
                        </span>
                        {when && (
                          <span className="text-[#525252] tabular-nums">
                            {formatShortDate(when)}
                          </span>
                        )}
                        {m.state === "invalidated" && (
                          <span className="text-rose-400">invalidated</span>
                        )}
                      </div>
                      {m.id && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {confirmDeleteId === m.id ? (
                            <>
                              <button
                                onClick={() => handleDeleteMemory(m.id)}
                                className="text-rose-400 hover:text-rose-300"
                              >
                                [confirm]
                              </button>
                              <button
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-[#737373] hover:text-white"
                              >
                                [cancel]
                              </button>
                            </>
                          ) : (
                            <button
                              onClick={() => setConfirmDeleteId(m.id)}
                              className="text-[#525252] hover:text-rose-400 transition-colors"
                            >
                              [delete]
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="text-xs text-[#e5e5e5] leading-relaxed whitespace-pre-wrap break-words">
                      {text}
                    </div>

                    {(contextStr || entities.length > 0) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px]">
                        {contextStr && (
                          <span className="px-1.5 py-0.5 border border-[#1f1f1f] text-[#737373] truncate max-w-xs">
                            {contextStr}
                          </span>
                        )}
                        {entities.slice(0, 6).map((ent) => (
                          <span
                            key={ent}
                            className="px-1.5 py-0.5 border border-[#1f1f1f] text-[#a3a3a3]"
                          >
                            {ent}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {canLoadMore && (
                <div className="pt-2 flex justify-center">
                  <button
                    onClick={() =>
                      loadHindsightBrowse(activeBank, hsQuery, hsType, hsOffset + hsLimit, true)
                    }
                    disabled={hsLoading}
                    className="px-3 py-1.5 border border-[#1f1f1f] text-xs text-cyan-300 hover:bg-cyan-500/10 disabled:opacity-40"
                  >
                    {hsLoading ? "loading..." : "[load more]"}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
