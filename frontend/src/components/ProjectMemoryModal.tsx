import { useEffect, useState } from "react";
import { api } from "../api";
import type { Project } from "../types";

interface Props {
  project: Project | null;
  onClose: () => void;
  onUpdated: (project: Project) => void;
  onToast: (msg: string) => void;
}

export function ProjectMemoryModal({ project, onClose, onUpdated, onToast }: Props) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    setText(project?.shared_memory || "");
  }, [project]);

  if (!project) return null;

  const estTokens = Math.ceil(text.trim().length / 4);

  async function handleSave() {
    if (!project) return;
    setSaving(true);
    try {
      const updated = await api.updateProject(project.id, { shared_memory: text });
      onUpdated(updated);
      onToast("Saved shared project brief");
      onClose();
    } catch (err: any) {
      onToast(err.message || "Failed to save project brief");
    } finally {
      setSaving(false);
    }
  }

  async function handleSync() {
    if (!project) return;
    setSyncing(true);
    try {
      const updated = await api.syncProjectMemory(project.id);
      setText(updated.shared_memory || "");
      onUpdated(updated);
      onToast("Synthesized project brief on M4 Mini ($0.00)");
    } catch (err: any) {
      onToast(err.message || "Failed to sync project brief");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-[var(--border)] bg-[var(--card)] bevel-panel overflow-hidden flex flex-col"
      >
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold truncate">Shared Memory · {project.name}</h2>
            <p className="text-xs text-[var(--muted-foreground)] mt-0.5">
              Pinned in the cached system prompt (~75–90% off) for every chat in this project, while granular project memories are retrieved on demand (top 4).
            </p>
          </div>
          <button
            onClick={onClose}
            className="px-2 py-1 rounded-md hover:bg-[var(--secondary)] text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)] shrink-0"
          >
            ✕
          </button>
        </div>

        <div className="p-5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[var(--foreground)]">Project Brief</span>
            <span className={`font-mono tabular-nums ${estTokens > 300 ? "text-[var(--warning)]" : "text-[var(--muted-foreground)]"}`}>
              ~{estTokens} / 300 tokens
            </span>
          </div>

          <textarea
            rows={7}
            maxLength={1500}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Key architecture decisions, tech stack, conventions, and current goals shared across all chats in this project..."
            className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-xs leading-relaxed focus:outline-none focus:border-[var(--primary)] resize-y"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              onClick={handleSync}
              disabled={syncing || saving}
              className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--secondary)] text-xs font-medium disabled:opacity-50"
            >
              {syncing ? "Synthesizing..." : "Sync from Chats (M4 · $0)"}
            </button>
            <div className="flex items-center gap-2">
              <button
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg hover:bg-[var(--secondary)] text-xs text-[var(--muted-foreground)]"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving || syncing}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] text-xs font-semibold hover:opacity-90 disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Brief"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
