import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { Attachment, Snippet, SystemStatus, Task } from "../types";
import { HermesMascot, type MascotMood } from "./HermesMascot";
import { inferRouteTier } from "./ChatStream";

interface Props {
  sending: boolean;
  compacting: boolean;
  status: SystemStatus | null;
  activeTask: Task | null;
  contextTokens: number;
  showMobileCompanion?: boolean;
  companionMood?: MascotMood;
  companionLabel?: string;
  onPokeCompanion?: () => void;
  onDoubleClickCompanion?: () => void;
  onSend: (prompt: string, attachments: Attachment[]) => void;
  onQueuePrompt?: (prompt: string, attachments: Attachment[]) => void;
  queuedPrompts?: { prompt: string; attachments: Attachment[] }[];
  onRemoveQueued?: (idx: number) => void;
  onStop: () => void;
  onCompact: () => void;
  onInputActivityChange?: (active: boolean) => void;
  onOpenAnalytics: () => void;
  onOpenCmd: () => void;
  onUpload: (file: File) => Promise<Attachment | null>;
}

const BUILTIN_COMMANDS: Snippet[] = [
  { command: "compact", label: "Compact context & reset token history", prompt: "" }
];

function formatTok(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

export function Composer({
  sending,
  compacting,
  status,
  contextTokens,
  showMobileCompanion = false,
  companionMood = "idle",
  companionLabel = "",
  onPokeCompanion,
  onDoubleClickCompanion,
  onSend,
  onQueuePrompt,
  queuedPrompts = [],
  onRemoveQueued,
  onStop,
  onCompact,
  onInputActivityChange,
  onOpenAnalytics,
  onOpenCmd,
  onUpload
}: Props) {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [recording, setRecording] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [snippetDismissed, setSnippetDismissed] = useState(false);
  const [focused, setFocused] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recRef = useRef<any>(null);

  useEffect(() => {
    onInputActivityChange?.(focused || text.length > 0);
  }, [focused, text.length, onInputActivityChange]);

  useEffect(() => {
    api.listSnippets().then(setSnippets).catch(() => {});
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  const allCommands = [...BUILTIN_COMMANDS, ...snippets];
  const slashQuery =
    text.startsWith("/") && !text.includes("\n") && !text.includes(" ")
      ? text.slice(1).toLowerCase()
      : null;

  const matchingSnippets =
    slashQuery !== null && !snippetDismissed
      ? allCommands.filter(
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
    if (s.command === "compact") {
      setText("");
      setSnippetDismissed(false);
      onCompact();
      return;
    }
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
    if (clean === "/compact") {
      setText("");
      onCompact();
      return;
    }
    if ((!clean && attachments.length === 0) || compacting || uploading) return;
    const promptToSend = clean || "Analyze the attached file(s).";
    const attached = [...attachments];
    if (sending) {
      if (!onQueuePrompt) return;
      setText("");
      setAttachments([]);
      setSnippetDismissed(false);
      onQueuePrompt(promptToSend, attached);
      return;
    }
    setText("");
    setAttachments([]);
    setSnippetDismissed(false);
    onSend(promptToSend, attached);
  }

  const remaining = status?.credits.remaining_usd;
  const balStr = remaining !== null && remaining !== undefined ? `$${remaining.toFixed(2)}` : "--";
  const todayStr = status ? `-$${status.today_spend_usd.toFixed(2)}` : "$0.00";
  const mainModel = status?.hermes.default_model?.split("/").pop() || "hermes";
  const mainTier = inferRouteTier(status?.hermes.default_model || "");
  const localOnline = status?.m4_mini.online ?? false;
  const localLatency = status?.m4_mini.latency_ms ?? 0;

  const tokColor =
    contextTokens > 32000
      ? "text-[#f87171]"
      : contextTokens > 16000
        ? "text-amber-400"
        : "text-[#34d399]";
  const tokLabel = contextTokens > 32000 ? "high" : contextTokens > 16000 ? "med" : "ok";

  const canCompact = contextTokens > 400 && !sending && !compacting;

  return (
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
      className={`shrink-0 border-t px-5 sm:px-8 pt-2.5 safe-bottom bg-[#000000] relative transition-colors ${
        dragging ? "border-amber-400 bg-amber-500/[0.04]" : "border-[#1f1f1f]"
      }`}
    >
      {/* Bar-free mobile companion perched on the top-right composer edge */}
      {showMobileCompanion && (
        <div className="flex sm:hidden items-end gap-1.5 absolute right-4 -top-[56px] z-20 pointer-events-none select-none">
          {companionLabel && (
            <span
              className={`mb-2.5 px-1.5 py-0.5 rounded bg-black/85 text-[10px] tracking-wider max-w-[140px] truncate ${
                companionMood === "cast-obsidian"
                  ? "text-purple-400/95"
                  : companionMood === "cast-hindsight"
                    ? "text-cyan-400/95"
                    : companionMood === "cast-sync"
                      ? "text-purple-300/95"
                      : "text-amber-400/90"
              }`}
            >
              {companionLabel}
            </span>
          )}
          <div className="pointer-events-auto">
            <HermesMascot
              size="prompt"
              variant="chibi"
              mood={companionMood}
              onClick={onPokeCompanion}
              onDoubleClick={onDoubleClickCompanion}
              title="Fairy Godfather · tap to say hi"
            />
          </div>
        </div>
      )}

      {matchingSnippets.length > 0 && (
        <div className="absolute bottom-full left-5 right-5 sm:left-8 sm:right-8 mb-1 max-w-3xl mx-auto border border-[#1f1f1f] bg-[#050505] p-1 space-y-0.5 z-20 max-h-52 overflow-y-auto text-xs">
          {matchingSnippets.map((s, idx) => {
            const active = idx === selectedIdx;
            return (
              <button
                key={s.command}
                type="button"
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => applySnippet(s)}
                className={`w-full px-2.5 py-1 text-left flex items-center justify-between gap-3 transition-colors ${
                  active ? "bg-amber-500/15 text-white" : "text-[#a3a3a3] hover:bg-white/[0.04]"
                }`}
              >
                <span className="text-amber-400 font-semibold shrink-0">/{s.command}</span>
                <span className="truncate flex-1">{s.label}</span>
                {active && <span className="text-[10px] text-[#737373] shrink-0">↵</span>}
              </button>
            );
          })}
        </div>
      )}

      {queuedPrompts.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pb-2 max-w-3xl mx-auto w-full text-[11px]">
          <span className="text-[#525252] shrink-0">queued:</span>
          {queuedPrompts.map((q, idx) => (
            <div
              key={`q-${idx}-${q.prompt.slice(0, 12)}`}
              className="flex items-center gap-1.5 px-2 py-0.5 border border-amber-500/35 bg-amber-500/10 text-amber-200 max-w-[240px]"
            >
              <span className="truncate">{q.prompt}</span>
              {onRemoveQueued && (
                <button
                  onClick={() => onRemoveQueued(idx)}
                  className="text-amber-400/80 hover:text-[#f87171] shrink-0"
                  title="Remove from queue"
                >
                  ×
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {(attachments.length > 0 || uploading) && (
        <div className="flex flex-wrap items-center gap-2 pb-2 max-w-3xl mx-auto w-full text-xs">
          {attachments.map((att, idx) => (
            <div
              key={`${att.filename}-${idx}`}
              className="flex items-center gap-2 px-2 py-0.5 border border-[#1f1f1f] bg-[#080808]"
            >
              {att.kind === "image" && att.media_url ? (
                <img src={att.media_url} alt={att.filename} className="w-5 h-5 object-cover" />
              ) : (
                <span className="text-[10px] text-[#737373]">doc</span>
              )}
              <span className="max-w-[140px] truncate text-[#d4d4d4]">{att.filename}</span>
              <button
                onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                className="text-[#737373] hover:text-[#f87171]"
              >
                ×
              </button>
            </div>
          ))}
          {uploading && <span className="text-[11px] text-[#737373]">uploading…</span>}
        </div>
      )}

      <div className="max-w-3xl mx-auto w-full flex items-start gap-2.5">
        <span className="font-bold text-amber-400 select-none shrink-0 mt-0.5 text-sm">❯</span>
        <textarea
          ref={textareaRef}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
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
          placeholder={sending ? "queue next prompt (runs when done)…" : "ask hermes anything…"}
          className="flex-1 min-h-[24px] max-h-[180px] overflow-y-auto bg-transparent text-[16px] sm:text-sm text-white placeholder-[#525252] resize-none focus:outline-none leading-relaxed"
        />

        <div className="flex items-center gap-2 shrink-0 text-xs mt-0.5">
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
            aria-label="Attach file, PDF, or image"
            className="text-[#9ca3af] hover:text-[#e5e5e5] transition-colors"
          >
            [+]
          </button>
          {hasSpeech && (
            <button
              type="button"
              onClick={toggleVoice}
              title={recording ? "Stop voice dictation" : "Voice input"}
              aria-label={recording ? "Stop voice dictation" : "Start voice dictation"}
              className={recording ? "text-[#f87171] animate-pulse" : "text-[#9ca3af] hover:text-[#e5e5e5]"}
            >
              [mic]
            </button>
          )}
          {sending ? (
            <>
              {(text.trim() || attachments.length > 0) && onQueuePrompt && (
                <button
                  onClick={submit}
                  title="Queue next prompt"
                  aria-label="Queue next prompt"
                  className="text-amber-400 hover:text-amber-300 transition-colors"
                >
                  [queue]
                </button>
              )}
              <button
                onClick={onStop}
                title="Stop generating"
                aria-label="Stop generating"
                className="text-[#f87171] hover:underline"
              >
                [stop]
              </button>
            </>
          ) : (
            <button
              onClick={submit}
              disabled={uploading || compacting || (!text.trim() && attachments.length === 0)}
              title="Send (Enter)"
              aria-label="Send message"
              className="text-amber-400 hover:text-amber-300 disabled:text-[#666666] transition-colors"
            >
              [send]
            </button>
          )}
        </div>
      </div>

      {/* Single-line Hermes TUI Bottom Status Bar */}
      <div className="mt-2 pt-1.5 border-t border-[#141414] flex flex-nowrap items-center justify-between gap-2 text-xs text-[#9ca3af] overflow-hidden min-h-[22px]">
        <div className="flex flex-nowrap items-center gap-x-2 min-w-0 truncate">
          <span className={`shrink-0 ${compacting ? "text-amber-400" : sending ? "text-amber-300" : "text-[#34d399]"}`}>
            ● {compacting ? "compacting" : sending ? "working" : "ready"}
          </span>
          <span className="text-[#525252] shrink-0" aria-hidden="true">│</span>
          <span className="text-[#d4d4d4] truncate">{mainModel}</span>
          {mainTier && (
            <span className={`hidden sm:inline shrink-0 px-1.5 py-0.5 border text-[11px] leading-none ${mainTier.badgeClass}`}>
              {mainTier.label}
            </span>
          )}
          <span className="text-[#525252] shrink-0" aria-hidden="true">│</span>
          <span className={`tabular-nums shrink-0 ${tokColor}`}>
            ~{formatTok(contextTokens)} tok ({tokLabel})
          </span>
          <button
            onClick={onCompact}
            disabled={!canCompact}
            title="Summarize this conversation into a fresh, low-token session"
            aria-label="Compact conversation context"
            className="text-amber-400 hover:text-amber-300 disabled:text-[#666666] transition-colors shrink-0"
          >
            [compact]
          </button>
          <span className="text-[#525252] hidden sm:inline shrink-0" aria-hidden="true">│</span>
          <span className="hidden sm:inline shrink-0">
            omlx {localOnline ? `${localLatency}ms` : "off"}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={onOpenAnalytics}
            title="Open Spend & Cache Savings"
            aria-label="Open spend and cache savings analytics"
            className="hover:text-[#e5e5e5] transition-colors tabular-nums"
          >
            credits <span className="text-amber-400">{balStr}</span>{" "}
            <span className="hidden sm:inline text-[#9ca3af]">({todayStr} today)</span>
          </button>
          <span className="text-[#525252] hidden sm:inline" aria-hidden="true">│</span>
          <button
            onClick={onOpenCmd}
            aria-label="Open command palette"
            className="hidden sm:inline hover:text-[#e5e5e5] transition-colors"
          >
            ⌘K
          </button>
        </div>
      </div>
    </div>
  );
}
