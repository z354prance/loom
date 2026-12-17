import { useRef, useState } from "react";
import type { ModeId } from "../types";

const MODES: { id: ModeId; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "local", label: "M4 Local $0" },
  { id: "fast", label: "Fast" },
  { id: "frontier", label: "Code" },
  { id: "reasoning", label: "Reason" },
  { id: "image", label: "Image" }
];

interface Props {
  mode: ModeId;
  sending: boolean;
  onModeChange: (m: ModeId) => void;
  onSend: (prompt: string) => void;
  onUpload: (file: File) => void;
}

export function Composer({ mode, sending, onModeChange, onSend, onUpload }: Props) {
  const [text, setText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  function submit() {
    const clean = text.trim();
    if (!clean || sending) return;
    setText("");
    onSend(clean);
  }

  return (
    <div className="shrink-0 px-4 sm:px-6 pb-4 pt-1">
      <div className="max-w-2xl mx-auto rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 space-y-2.5 bevel-panel composer-focus transition-all">
        <textarea
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Ask anything, paste logs, or press Ctrl+K for commands..."
          className="w-full bg-transparent text-sm text-[var(--foreground)] placeholder-[var(--placeholder)] resize-none focus:outline-none leading-relaxed"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
          <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap py-0.5">
            {MODES.map((m) => (
              <button
                key={m.id}
                onClick={() => onModeChange(m.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  mode === m.id
                    ? "bg-[var(--primary)]/15 text-[var(--primary)] border border-[var(--primary)]/35"
                    : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--secondary)]"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onUpload(f);
                e.target.value = "";
              }}
            />
            <button
              onClick={() => fileRef.current?.click()}
              title="Upload file to workspace"
              className="p-1.5 rounded-lg hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
              </svg>
            </button>
            <button
              onClick={submit}
              disabled={sending || !text.trim()}
              title="Send (Enter)"
              className="w-7 h-7 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-40 flex items-center justify-center shrink-0"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M12 5l7 7-7 7" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
