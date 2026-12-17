import { useEffect, useState } from "react";
import { api } from "../api";
import type { MemoryCard, TokenBreakdown } from "../types";

export type XrayTab = "xray" | "all" | "profile";

interface Props {
  open: boolean;
  initialTab: XrayTab;
  tokens: TokenBreakdown;
  memories: MemoryCard[];
  summary: string;
  onClose: () => void;
  onDeleteMemory: (id: string) => void;
  onCompactNow: () => void;
  onSaveSummary: (summary: string) => void;
  onToast: (msg: string) => void;
  onRefresh: () => void;
}

const CATEGORIES = ["all", "preference", "project", "lesson", "fact"] as const;

export function XrayDrawer({
  open,
  initialTab,
  tokens,
  memories,
  summary,
  onClose,
  onDeleteMemory,
  onCompactNow,
  onSaveSummary,
  onToast,
  onRefresh
}: Props) {
  const [tab, setTab] = useState<XrayTab>(initialTab);
  const [draftSummary, setDraftSummary] = useState(summary);

  // All Memories state
  const [allMemories, setAllMemories] = useState<MemoryCard[]>([]);
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState<string>("all");
  const [adding, setAdding] = useState(false);
  const [newCat, setNewCat] = useState("preference");
  const [newContent, setNewContent] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCat, setEditCat] = useState("fact");
  const [editContent, setEditContent] = useState("");

  // Profile state
  const [profileText, setProfileText] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    setDraftSummary(summary);
  }, [summary]);

  useEffect(() => {
    if (!open) return;
    if (tab === "all") {
      api.listMemories().then(setAllMemories).catch(() => {});
    } else if (tab === "profile") {
      api.getProfile().then((r) => setProfileText(r.user_profile || "")).catch(() => {});
    }
  }, [open, tab]);

  if (!open) return null;

  const tot = tokens.system + tokens.memories + tokens.summary + tokens.recent;
  const pct = (v: number) => `${tot > 0 ? Math.max(2, Math.round((v / tot) * 100)) : 25}%`;

  const filteredMemories = allMemories.filter((m) => {
    const matchesCat = catFilter === "all" || m.category === catFilter;
    const matchesSearch = !search.trim() || m.content.toLowerCase().includes(search.toLowerCase());
    return matchesCat && matchesSearch;
  });

  const profileTokens = Math.ceil(profileText.length / 4);

  async function handleCreateMemory(e: React.FormEvent) {
    e.preventDefault();
    if (!newContent.trim()) return;
    await api.createMemory(newCat, newContent.trim());
    setNewContent("");
    setAdding(false);
    setAllMemories(await api.listMemories());
    onRefresh();
    onToast("Memory saved");
  }

  async function handleSaveEdit(id: string) {
    if (!editContent.trim()) return;
    await api.updateMemory(id, editCat, editContent.trim());
    setEditingId(null);
    setAllMemories(await api.listMemories());
    onRefresh();
    onToast("Memory updated");
  }

  async function handleSaveProfile() {
    setSavingProfile(true);
    try {
      await api.updateProfile(profileText);
      onRefresh();
      onToast("User profile saved");
    } finally {
      setSavingProfile(false);
    }
  }

  return (
    <div onClick={(e) => e.target === e.currentTarget && onClose()} className="fixed inset-0 bg-black/50 backdrop-blur-sm z-40 flex justify-end">
      <div className="w-full max-w-md bg-[var(--card)] border-l border-[var(--border)] h-full flex flex-col shadow-2xl">
        <div className="px-5 pt-4 pb-3 border-b border-[var(--border)] space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold">Context X-Ray &amp; Memory</h2>
              <p className="text-xs text-[var(--muted-foreground)] mt-0.5">Managed free by M4 Mac Mini</p>
            </div>
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-[var(--secondary)] text-[var(--muted-foreground)]">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--background)] border border-[var(--border)] text-xs">
            {(
              [
                { id: "xray", label: "This Turn" },
                { id: "all", label: "All Memories" },
                { id: "profile", label: "User Profile" }
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex-1 py-1 rounded-md font-medium transition-colors ${
                  tab === t.id ? "bg-[var(--card)] text-[var(--foreground)] border border-[var(--border)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === "xray" && (
            <>
              <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold">Next-Turn Prompt Budget</span>
                  <span className="font-mono font-semibold text-[var(--primary)]">{tot.toLocaleString()} tokens</span>
                </div>
                <div className="h-2 w-full rounded-full overflow-hidden flex gap-0.5 bg-[var(--secondary)]">
                  <div className="bg-[var(--chart-1)] rounded-l-full" style={{ width: pct(tokens.system) }} />
                  <div className="bg-[var(--chart-2)]" style={{ width: pct(tokens.memories) }} />
                  <div className="bg-[var(--chart-3)]" style={{ width: pct(tokens.summary) }} />
                  <div className="bg-[var(--chart-4)] rounded-r-full" style={{ width: pct(tokens.recent) }} />
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1 text-xs text-[var(--muted-foreground)]">
                  <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[var(--chart-1)]" />System ({tokens.system})</div>
                  <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[var(--chart-2)]" />Memories ({tokens.memories})</div>
                  <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[var(--chart-3)]" />Summary ({tokens.summary})</div>
                  <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[var(--chart-4)]" />Recent ({tokens.recent})</div>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[var(--muted-foreground)] uppercase tracking-wider">Injected Memories</h3>
                  <span className="px-2 py-0.5 rounded-full bg-[var(--secondary)] font-mono text-xs">{memories.length} active</span>
                </div>
                <div className="space-y-2">
                  {memories.map((mem) => (
                    <div key={mem.id} className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] flex items-start justify-between gap-2.5 text-xs">
                      <div className="space-y-1">
                        <span className="px-1.5 py-0.5 rounded bg-[var(--secondary)] text-[var(--muted-foreground)] uppercase text-xs font-medium">{mem.category}</span>
                        <p className="leading-relaxed">{mem.content}</p>
                      </div>
                      <button
                        onClick={() => onDeleteMemory(mem.id)}
                        title="Forget memory"
                        className="p-1 rounded-md hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--error)]"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {memories.length === 0 && (
                    <div className="text-xs text-[var(--muted-foreground)]">No memories injected for this turn yet.</div>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[var(--muted-foreground)] uppercase tracking-wider">Compacted Summary</h3>
                  <button
                    onClick={onCompactNow}
                    className="px-2.5 py-1 rounded-lg bg-[var(--primary)]/15 text-[var(--primary)] border border-[var(--primary)]/35 text-xs font-medium hover:opacity-90"
                  >
                    Compact Now ($0.00)
                  </button>
                </div>
                <textarea
                  rows={5}
                  value={draftSummary}
                  onChange={(e) => setDraftSummary(e.target.value)}
                  onBlur={() => onSaveSummary(draftSummary)}
                  placeholder="Older turns fold here automatically once history grows..."
                  className="w-full p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] text-xs leading-relaxed focus:outline-none focus:border-[var(--primary)]"
                />
              </div>
            </>
          )}

          {tab === "all" && (
            <div className="space-y-3.5 text-xs">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search memories..."
                  className="flex-1 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] focus:outline-none focus:border-[var(--primary)]"
                />
                <button
                  onClick={() => setAdding((v) => !v)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold shrink-0"
                >
                  {adding ? "Cancel" : "+ Add"}
                </button>
              </div>

              <div className="flex items-center gap-1 overflow-x-auto pb-1">
                {CATEGORIES.map((c) => (
                  <button
                    key={c}
                    onClick={() => setCatFilter(c)}
                    className={`px-2 py-1 rounded-md capitalize ${
                      catFilter === c ? "bg-[var(--primary)]/15 text-[var(--primary)] border border-[var(--primary)]/35" : "text-[var(--muted-foreground)] hover:bg-[var(--secondary)]"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>

              {adding && (
                <form onSubmit={handleCreateMemory} className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2">
                  <select
                    value={newCat}
                    onChange={(e) => setNewCat(e.target.value)}
                    className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--card)]"
                  >
                    <option value="preference">preference</option>
                    <option value="project">project</option>
                    <option value="lesson">lesson</option>
                    <option value="fact">fact</option>
                  </select>
                  <textarea
                    rows={2}
                    value={newContent}
                    onChange={(e) => setNewContent(e.target.value)}
                    placeholder="E.g., Prefer TypeScript + Tailwind with surgical diffs..."
                    className="w-full p-2 rounded-lg border border-[var(--border)] bg-[var(--card)] focus:outline-none focus:border-[var(--primary)]"
                  />
                  <button type="submit" className="w-full py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold">
                    Save Memory
                  </button>
                </form>
              )}

              <div className="space-y-2">
                {filteredMemories.map((mem) => (
                  <div key={mem.id} className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2">
                    {editingId === mem.id ? (
                      <div className="space-y-2">
                        <select
                          value={editCat}
                          onChange={(e) => setEditCat(e.target.value)}
                          className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--card)]"
                        >
                          <option value="preference">preference</option>
                          <option value="project">project</option>
                          <option value="lesson">lesson</option>
                          <option value="fact">fact</option>
                        </select>
                        <textarea
                          rows={2}
                          value={editContent}
                          onChange={(e) => setEditContent(e.target.value)}
                          className="w-full p-2 rounded-lg border border-[var(--border)] bg-[var(--card)] focus:outline-none focus:border-[var(--primary)]"
                        />
                        <div className="flex justify-end gap-1.5">
                          <button onClick={() => setEditingId(null)} className="px-2.5 py-1 rounded border border-[var(--border)]">
                            Cancel
                          </button>
                          <button onClick={() => handleSaveEdit(mem.id)} className="px-2.5 py-1 rounded bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold">
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1">
                          <span className="px-1.5 py-0.5 rounded bg-[var(--secondary)] text-[var(--muted-foreground)] uppercase font-medium">{mem.category}</span>
                          <p className="leading-relaxed">{mem.content}</p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => {
                              setEditingId(mem.id);
                              setEditCat(mem.category);
                              setEditContent(mem.content);
                            }}
                            title="Edit memory"
                            className="px-1.5 py-0.5 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                          >
                            Edit
                          </button>
                          <button
                            onClick={async () => {
                              await onDeleteMemory(mem.id);
                              setAllMemories((prev) => prev.filter((m) => m.id !== mem.id));
                            }}
                            title="Delete memory"
                            className="p-1 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--error)]"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
                {filteredMemories.length === 0 && (
                  <div className="text-center py-6 text-[var(--muted-foreground)]">No matching memories found.</div>
                )}
              </div>
            </div>
          )}

          {tab === "profile" && (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Pinned User Profile</span>
                <span className={`font-mono ${profileTokens > 400 ? "text-[var(--warning)]" : "text-[var(--success)]"}`}>
                  ~{profileTokens} / 400 tok · cached
                </span>
              </div>
              <p className="text-[var(--muted-foreground)] leading-relaxed">
                This short profile is always pinned in the cached prompt prefix across all tasks. Keep it compact (stack, hardware, tone preferences).
              </p>
              <textarea
                rows={8}
                value={profileText}
                onChange={(e) => setProfileText(e.target.value)}
                placeholder="E.g., Homelab runs Unraid + 24GB M4 Mac Mini. Prefer Python/FastAPI, React/TypeScript, concise answers, and surgical diffs."
                className="w-full p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] leading-relaxed focus:outline-none focus:border-[var(--primary)]"
              />
              <button
                onClick={handleSaveProfile}
                disabled={savingProfile}
                className="w-full py-2 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold hover:opacity-90"
              >
                {savingProfile ? "Saving..." : "Save User Profile"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
