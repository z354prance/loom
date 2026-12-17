import { useEffect, useState } from "react";
import type { MemoryCard, TokenBreakdown } from "../types";

interface Props {
  open: boolean;
  tokens: TokenBreakdown;
  memories: MemoryCard[];
  summary: string;
  onClose: () => void;
  onDeleteMemory: (id: string) => void;
  onCompactNow: () => void;
  onSaveSummary: (summary: string) => void;
}

export function XrayDrawer({
  open,
  tokens,
  memories,
  summary,
  onClose,
  onDeleteMemory,
  onCompactNow,
  onSaveSummary
}: Props) {
  const [draftSummary, setDraftSummary] = useState(summary);

  useEffect(() => {
    setDraftSummary(summary);
  }, [summary]);

  if (!open) return null;

  const tot = tokens.system + tokens.memories + tokens.summary + tokens.recent;
  const pct = (v: number) => `${tot > 0 ? Math.max(2, Math.round((v / tot) * 100)) : 25}%`;

  return (
    <div onClick={(e) => e.target === e.currentTarget && onClose()} className="fixed inset-0 bg-black/50 backdrop-blur-sm z-40 flex justify-end">
      <div className="w-full max-w-md bg-[var(--card)] border-l border-[var(--border)] h-full flex flex-col shadow-2xl">
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold">Context X-Ray &amp; Memory</h2>
            <p className="text-xs text-[var(--muted-foreground)] mt-0.5">Live prompt budget · Managed free by M4 Mini</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-[var(--secondary)] text-[var(--muted-foreground)]">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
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
        </div>
      </div>
    </div>
  );
}
