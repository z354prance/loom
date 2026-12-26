import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { Attachment, Snippet } from "../types";

interface Props {
  sending: boolean;
  onSend: (prompt: string, attachments: Attachment[]) => void;
  onStop: () => void;
  onUpload: (file: File) => Promise<Attachment | null>;
}

export function Composer({ sending, onSend, onStop, onUpload }: Props) {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [recording, setRecording] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [snippetDismissed, setSnippetDismissed] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recRef = useRef<any>(null);

  useEffect(() => {
    api.listSnippets().then(setSnippets).catch(() => {});
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  const slashQuery =
    text.startsWith("/") && !text.includes("\n") && !text.includes(" ")
      ? text.slice(1).toLowerCase()
      : null;

  const matchingSnippets =
    slashQuery !== null && !snippetDismissed
      ? snippets.filter(
          (s) =>
            s.command.toLowerCase().startsWith(slashQuery) ||
            s.label.toLowerCase().includes(slashQuery)
        )
      : [];

  useEffect(() => {
    setSelectedIdx(0);
    if (slashQuery === null) setSnippetDismissed(false);
  }, [slashQuery]);

  function applySnippet(s: Snippet) {
    setText(`${s.prompt} `);
    setSelectedIdx(0);
    setSnippetDismissed(false);
    textareaRef.current?.focus();
  }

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

  const hasSpeech =
    typeof window !== "undefined" &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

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
    setSnippetDismissed(false);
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
        className={`max-w-3xl mx-auto rounded-2xl border bg-[var(--card)] px-3.5 pt-3 pb-2.5 space-y-2 bevel-panel composer-focus transition-all relative ${
          dragging ? "border-[var(--primary)] ring-1 ring-[var(--primary)]" : "border-[var(--border)]"
        }`}
      >
        {matchingSnippets.length > 0 && (
          <div className="absolute bottom-full left-0 right-0 mb-2 rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-xl p-1.5 space-y-0.5 z-20 max-h-52 overflow-y-auto">
            {matchingSnippets.map((s, idx) => {
              const active = idx === selectedIdx;
              return (
                <button
                  key={s.command}
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => applySnippet(s)}
                  className={`w-full px-2.5 py-1.5 rounded-lg text-left flex items-center justify-between gap-3 text-xs transition-colors ${
                    active ? "bg-[var(--primary)]/14 text-[var(--foreground)]" : "hover:bg-[var(--secondary)]"
                  }`}
                >
                  <span className="font-mono text-[var(--primary)] font-semibold shrink-0">/{s.command}</span>
                  <span className="text-[var(--muted-foreground)] truncate flex-1">{s.label}</span>
                  {active && (
                    <span className="font-mono text-[10px] text-[var(--muted-foreground)] shrink-0">↵</span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {(attachments.length > 0 || uploading) && (
          <div className="flex flex-wrap items-center gap-2 pb-0.5">
            {attachments.map((att, idx) => (
              <div
                key={`${att.filename}-${idx}`}
                className="flex items-center gap-2 px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs"
              >
                {att.kind === "image" && att.media_url ? (
                  <img src={att.media_url} alt={att.filename} className="w-6 h-6 rounded object-cover" />
                ) : (
                  <span className="px-1.5 py-0.5 rounded bg-[var(--secondary)] font-mono text-[10px] text-[var(--muted-foreground)]">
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
          ref={textareaRef}
          rows={1}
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
            if (matchingSnippets.length > 0) {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIdx((i) => (i + 1) % matchingSnippets.length);
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIdx((i) => (i - 1 + matchingSnippets.length) % matchingSnippets.length);
                return;
              }
              if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
                e.preventDefault();
                applySnippet(matchingSnippets[selectedIdx] || matchingSnippets[0]);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setSnippetDismissed(true);
                return;
              }
            }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Message Hermes..."
          className="w-full min-h-[28px] max-h-[200px] overflow-y-auto bg-transparent text-sm text-[var(--foreground)] placeholder-[var(--placeholder)] resize-none focus:outline-none leading-relaxed"
        />

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 min-w-0">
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
              className="p-1.5 rounded-lg hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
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
            {!text && attachments.length === 0 && (
              <span className="ml-1 font-mono text-[11px] text-[var(--muted-foreground)]/60 truncate hidden sm:inline">
                / snippets
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {sending ? (
              <button
                onClick={onStop}
                title="Stop generating"
                className="w-7 h-7 rounded-lg bg-[var(--error)]/20 text-[var(--error)] border border-[var(--error)]/40 hover:opacity-90 flex items-center justify-center shrink-0 transition-opacity"
              >
                <span className="w-2.5 h-2.5 rounded-sm bg-[var(--error)]" />
              </button>
            ) : (
              <button
                onClick={submit}
                disabled={uploading || (!text.trim() && attachments.length === 0)}
                title="Send (Enter)"
                className="w-7 h-7 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-35 flex items-center justify-center shrink-0 transition-opacity"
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
