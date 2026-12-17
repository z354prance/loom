import { useEffect, useRef, useState } from "react";

export interface CommandItem {
  label: string;
  hint: string;
  run: () => void;
}

interface Props {
  open: boolean;
  commands: CommandItem[];
  onClose: () => void;
}

export function CommandPalette({ open, commands, onClose }: Props) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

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
            placeholder="Type a command or search actions..."
            className="w-full bg-transparent text-sm focus:outline-none placeholder-[var(--placeholder)]"
          />
          <span className="px-1.5 py-0.5 rounded bg-[var(--secondary)] font-mono text-xs text-[var(--muted-foreground)]">ESC</span>
        </div>
        <div className="max-h-72 overflow-y-auto p-2 space-y-0.5 text-xs">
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
          {filtered.length === 0 && (
            <div className="px-3 py-4 text-center text-[var(--muted-foreground)]">No matching commands</div>
          )}
        </div>
      </div>
    </div>
  );
}
