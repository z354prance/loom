import { useEffect, useState } from "react";
import type { Project } from "../types";

interface Props {
  project: Project | null;
  onSave: (projectId: string, sharedMemory: string) => Promise<void>;
  onClose: () => void;
}

export function ProjectMemoryModal({ project, onSave, onClose }: Props) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setText(project?.shared_memory || "");
  }, [project?.id, project?.shared_memory]);

  if (!project) return null;

  const estTokens = text.trim() ? Math.max(1, Math.round(text.trim().length / 4)) : 0;

  async function handleSave() {
    if (!project) return;
    setSaving(true);
    try {
      await onSave(project.id, text);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#050505] border border-[#1f1f1f] flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 border-b border-[#1f1f1f] flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-amber-400 font-bold">▸</span>
            <span className="text-amber-400 truncate">{project.name}</span>
            <span className="text-[#525252]">/</span>
            <span className="text-[#e5e5e5]">shared-memory.md</span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className={`tabular-nums ${estTokens > 1500 ? "text-amber-400" : "text-[#737373]"}`}>
              ~{estTokens} tok
            </span>
            <button
              onClick={onClose}
              className="text-[#737373] hover:text-white transition-colors"
            >
              [esc]
            </button>
          </div>
        </div>

        <div className="px-4 py-2 border-b border-[#1f1f1f] text-[11px] text-[#737373]">
          Injected once at the start of every new or compacted chat in this project.
        </div>

        <textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`# Project Context\n- Key facts, goals, and constraints shared across chats\n- File paths (e.g. /Users/jerrybrewer/Obsidian/vault/budget.md)\n- Decisions already made`}
          className="flex-1 min-h-[260px] w-full bg-[#000000] text-xs text-[#e5e5e5] placeholder-[#404040] p-4 focus:outline-none resize-none leading-relaxed"
        />

        <div className="px-4 py-2.5 border-t border-[#1f1f1f] flex items-center justify-between gap-2 text-xs">
          <span className="text-[11px] text-[#525252]">
            Tip: Keep it concise to avoid token bloat.
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-2.5 py-1 border border-[#1f1f1f] text-[#a3a3a3] hover:text-white hover:border-[#333] transition-colors"
            >
              [close]
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-3 py-1 border border-amber-500/60 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 disabled:opacity-50 transition-colors"
            >
              {saving ? "[saving...]" : "[save]"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
