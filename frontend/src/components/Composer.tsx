import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { AgentProfile, Attachment, ModeId, Snippet } from "../types";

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
  agentId: string;
  agents: AgentProfile[];
  sending: boolean;
  onModeChange: (m: ModeId) => void;
  onAgentChange: (id: string) => void;
  onSend: (prompt: string, attachments: Attachment[]) => void;
  onStop: () => void;
  onUpload: (file: File) => Promise<Attachment | null>;
}

export function Composer({ mode, agentId, agents, sending, onModeChange, onAgentChange, onSend, onStop, onUpload }: Props) {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [recording, setRecording] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<any>(null);

  useEffect(() => {
    api.listSnippets().then(setSnippets).catch(() => {});
  }, []);

  const slashQuery = text.startsWith("/") && !text.includes("\n") && !text.includes(" ") ? text.slice(1).toLowerCase() : null;
  const matchingSnippets =
    slashQuery !== null
      ? snippets.filter((s) => s.command.toLowerCase().startsWith(slashQuery) || s.label.toLowerCase().includes(slashQuery))
      : [];

  function toggleVoice() {
    if (recording && recRef.current) {
      recRef.current.stop();
      setRecording(false);
      return;
    }
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) return;
    const rec = new SpeechRec();
    rec.continuous = false;
    rec.interimResults = false;
    rec.lang = "en-US";
    rec.onresult = (ev: any) => {
      const transcript = Array.from(ev.results || [])
        .map((r: any) => r[0]?.transcript || "")
        .join(" ")
        .trim();
      if (transcript) {
        setText((prev) => (prev ? `${prev.trim()} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setRecording(false);
    rec.onend = () => setRecording(false);
    recRef.current = rec;
    setRecording(true);
    rec.start();
  }

  const hasSpeech = typeof window !== "undefined" && Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  async function handleFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (list.length === 0) return;
    setUploading(true);
    try {
      for (const f of list) {
        const uploaded = await onUpload(f);
        if (uploaded) {
          setAttachments((prev) => [...prev, uploaded]);
        }
      }
    } finally {
      setUploading(false);
    }
  }

  function submit() {
    const clean = text.trim();
    if ((!clean && attachments.length === 0) || sending || uploading) return;
    const promptToSend = clean || "Analyze the attached file(s).";
    const attached = [...attachments];
    setText("");
    setAttachments([]);
    onSend(promptToSend, attached);
  }

  return (
    <div className="shrink-0 px-4 sm:px-6 pb-4 pt-1">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files?.length) {
            handleFiles(e.dataTransfer.files);
          }
        }}
        className={`max-w-2xl mx-auto rounded-2xl border bg-[var(--card)] p-3 space-y-2.5 bevel-panel composer-focus transition-all relative ${
          dragging ? "border-[var(--primary)] ring-1 ring-[var(--primary)]" : "border-[var(--border)]"
        }`}
      >
        {matchingSnippets.length > 0 && (
          <div className="absolute bottom-full left-0 right-0 mb-2 rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-xl p-1.5 space-y-0.5 z-20 max-h-48 overflow-y-auto">
            {matchingSnippets.map((s) => (
              <button
                key={s.command}
                type="button"
                onClick={() => setText(`${s.prompt} `)}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--secondary)] text-left flex items-center justify-between gap-3 text-xs"
              >
                <span className="font-mono text-[var(--primary)] font-semibold">/{s.command}</span>
                <span className="text-[var(--muted-foreground)] truncate flex-1">{s.label}</span>
              </button>
            ))}
          </div>
        )}
        {(attachments.length > 0 || uploading) && (
          <div className="flex flex-wrap items-center gap-2 pb-1">
            {attachments.map((att, idx) => (
              <div
                key={`${att.filename}-${idx}`}
                className="flex items-center gap-2 px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs"
              >
                {att.kind === "image" && att.media_url ? (
                  <img src={att.media_url} alt={att.filename} className="w-6 h-6 rounded object-cover" />
                ) : (
                  <span className="px-1.5 py-0.5 rounded bg-[var(--secondary)] font-mono text-[11px] text-[var(--muted-foreground)]">
                    DOC
                  </span>
                )}
                <span className="max-w-[140px] truncate">{att.filename}</span>
                <button
                  onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-[var(--muted-foreground)] hover:text-[var(--error)]"
                >
                  ×
                </button>
              </div>
            ))}
            {uploading && (
              <span className="text-xs text-[var(--muted-foreground)] font-mono">Uploading...</span>
            )}
          </div>
        )}

        <textarea
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const items = e.clipboardData?.items;
            if (!items) return;
            const imgs: File[] = [];
            for (const item of Array.from(items)) {
              if (item.type.startsWith("image/")) {
                const f = item.getAsFile();
                if (f) imgs.push(f);
              }
            }
            if (imgs.length > 0) {
              e.preventDefault();
              handleFiles(imgs);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Ask anything, drop files/PDFs, paste screenshots (Ctrl+V), or press Ctrl+K..."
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
            {agents.length > 0 && (
              <select
                value={agentId}
                onChange={(e) => onAgentChange(e.target.value)}
                title="Active Agent Persona"
                className="ml-1 px-2 py-1 rounded-md border border-[var(--border)] bg-[var(--background)] text-xs text-[var(--foreground)] focus:outline-none focus:border-[var(--primary)]"
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <input
              ref={fileRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) handleFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <button
              onClick={() => fileRef.current?.click()}
              title="Attach file, PDF, or image"
              className="p-1.5 rounded-lg hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
              </svg>
            </button>
            {hasSpeech && (
              <button
                type="button"
                onClick={toggleVoice}
                title={recording ? "Stop voice dictation" : "Voice input"}
                className={`p-1.5 rounded-lg transition-colors ${
                  recording
                    ? "bg-[var(--error)]/20 text-[var(--error)] animate-pulse"
                    : "hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                }`}
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" />
                </svg>
              </button>
            )}
            {sending ? (
              <button
                onClick={onStop}
                title="Stop generating"
                className="w-7 h-7 rounded-lg bg-[var(--error)]/20 text-[var(--error)] border border-[var(--error)]/40 hover:opacity-90 flex items-center justify-center shrink-0"
              >
                <span className="w-2.5 h-2.5 rounded-sm bg-[var(--error)]" />
              </button>
            ) : (
              <button
                onClick={submit}
                disabled={uploading || (!text.trim() && attachments.length === 0)}
                title="Send (Enter)"
                className="w-7 h-7 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-40 flex items-center justify-center shrink-0"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M12 5l7 7-7 7" />
                </svg>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
