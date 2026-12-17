import { useEffect, useRef, useState } from "react";
import { api } from "../api";

export interface CommandItem {
  label: string;
  hint: string;
  run: () => void;
}

interface Props {
  open: boolean;
  commands: CommandItem[];
  onSelectTask: (taskId: string) => void;
  onClose: () => void;
}

export function CommandPalette({ open, commands, onSelectTask, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [chatHits, setChatHits] = useState<{ task_id: string; task_title: string; snippet: string }[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setChatHits([]);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setChatHits([]);
      return;
    }
    const timer = setTimeout(() => {
      api.searchChats(query.trim()).then(setChatHits).catch(() => setChatHits([]));
    }, 180);
    return () => clearTimeout(timer);
  }, [open, query]);

  if (!open) return null;

  const filtered = commands.filter(
    (c) => c.label.toLowerCase().includes(query.toLowerCase()) || c.hint.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div onClick={(e) => e.target === e.currentTarget && onClose()} className="fixed inset-0 bg-black/55 backdrop-blur-sm z-50 flex items-start justify-center pt-[14vh] p-3">
      <div className="w-full max-w-lg rounded-2xl border border-[var(--border)] bg-[var(--card)] bevel-panel overflow-hidden shadow-2xl">
        <div className="px-4 py-3 border-b border-[var(--border)] flex items-center gap-2.5">
          <svg className="w-4 h-4 text-[var(--muted-foreground)] shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <circle cx="11" cy="11" r="8" />
            <path d="M21 21l-4.35-4.35" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search commands or past chats..."
            className="w-full bg-transparent text-sm focus:outline-none placeholder-[var(--placeholder)]"
          />
          <span className="px-1.5 py-0.5 rounded bg-[var(--secondary)] font-mono text-xs text-[var(--muted-foreground)]">ESC</span>
        </div>
        <div className="max-h-80 overflow-y-auto p-2 space-y-1 text-xs">
          {filtered.map((c) => (
            <button
              key={c.label}
              onClick={() => {
                onClose();
                c.run();
              }}
              className="w-full px-3 py-2 rounded-lg hover:bg-[var(--secondary)] flex items-center justify-between text-left"
            >
              <span className="font-medium">{c.label}</span>
              <span className="px-1.5 py-0.5 rounded bg-[var(--background)] font-mono text-[var(--muted-foreground)]">{c.hint}</span>
            </button>
          ))}

          {chatHits.length > 0 && (
            <div className="pt-2 border-t border-[var(--border)] space-y-0.5">
              <div className="px-3 py-1 text-[var(--muted-foreground)] font-semibold uppercase tracking-wider">Past Chats</div>
              {chatHits.map((hit, i) => (
                <button
                  key={`${hit.task_id}-${i}`}
                  onClick={() => {
                    onClose();
                    onSelectTask(hit.task_id);
                  }}
                  className="w-full px-3 py-2 rounded-lg hover:bg-[var(--secondary)] text-left space-y-0.5"
                >
                  <div className="font-medium text-[var(--foreground)] truncate">{hit.task_title}</div>
                  <div className="text-[var(--muted-foreground)] truncate">{hit.snippet}</div>
                </button>
              ))}
            </div>
          )}

          {filtered.length === 0 && chatHits.length === 0 && (
            <div className="px-3 py-4 text-center text-[var(--muted-foreground)]">No matching commands or chats</div>
          )}
        </div>
      </div>
    </div>
  );
}
