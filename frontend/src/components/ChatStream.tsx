import { useEffect, useRef, useState } from "react";
import type { Message, ToolLog } from "../types";
import { HermesMascot } from "./HermesMascot";
import { MarkdownContent } from "./MarkdownContent";

interface Props {
  messages: Message[];
  sending: boolean;
  streamingText: string;
  streamingThinking?: string;
  streamingModel: string;
  streamingStatus: string;
  onStarterPrompt: (prompt: string) => void;
  onCopy: (text: string) => void;
}

const STARTERS = [
  { title: "Recall from Hindsight", sub: "Cross-session memory", prompt: "What do you remember about my homelab setup and Obsidian vault?" },
  { title: "Save a note to Obsidian", sub: "Direct /vault write", prompt: "Create a quick scratch note in /vault/ideas.md for my next homelab project." },
  { title: "Build & preview an app", sub: "Live /preview/ split-pane", prompt: "Scaffold a small web dashboard and tell me what port the dev server runs on." },
  { title: "Generate an image", sub: "Via Hermes image_generate", prompt: "Generate an image of a sleek minimalist homelab server rack." }
];

export function ChatStream({
  messages,
  sending,
  streamingText,
  streamingThinking,
  streamingModel,
  streamingStatus,
  onStarterPrompt,
  onCopy
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const hasTts = typeof window !== "undefined" && "speechSynthesis" in window;

  useEffect(() => {
    return () => {
      window.speechSynthesis?.cancel();
    };
  }, []);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  }

  function toggleSpeak(msgId: string, content: string) {
    if (!hasTts) return;
    if (speakingId === msgId) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const clean = content.replace(/```[\s\S]*?```/g, " code block ").replace(/[#*_`>\[\]]/g, "");
    const utter = new SpeechSynthesisUtterance(clean);
    utter.onend = () => setSpeakingId(null);
    utter.onerror = () => setSpeakingId(null);
    setSpeakingId(msgId);
    window.speechSynthesis.speak(utter);
  }

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (isNearBottomRef.current) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [messages.length]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !sending) return;
    if (isNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [sending, streamingText, streamingThinking]);

  if (messages.length === 0) {
    return (
      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        <div className="max-w-3xl mx-auto h-full flex flex-col justify-center py-8 space-y-5">
          <div className="p-5 rounded-2xl border hermes-welcome bevel-panel flex flex-col sm:flex-row items-center gap-5">
            <HermesMascot size="lg" mood="idle" />
            <div className="space-y-2 text-center sm:text-left min-w-0">
              <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--primary)]">
                Hermes Agent // Loom Cockpit
              </div>
              <h2 className="text-lg font-semibold tracking-tight">Ready when you are.</h2>
              <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">
                Ask anything, build apps, or organize notes — Hermes coordinates tools, Obsidian, and Hindsight memory.
              </p>
              <div className="flex flex-wrap justify-center sm:justify-start gap-1.5 pt-1 font-mono text-[11px]">
                <span className="px-2 py-0.5 rounded-md border border-amber-500/25 bg-amber-500/10 text-amber-300">Hindsight MCP</span>
                <span className="px-2 py-0.5 rounded-md border border-amber-500/25 bg-amber-500/10 text-amber-300">Obsidian /vault</span>
                <span className="px-2 py-0.5 rounded-md border border-amber-500/25 bg-amber-500/10 text-amber-300">Live /preview/</span>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {STARTERS.map((s) => (
              <button
                key={s.title}
                onClick={() => onStarterPrompt(s.prompt)}
                className="group text-left p-3.5 rounded-xl border border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)]/50 transition-colors space-y-1 bevel-panel"
              >
                <div className="text-xs font-semibold flex items-center justify-between gap-2">
                  <span>{s.title}</span>
                  <span className="font-mono text-[var(--primary)] opacity-0 group-hover:opacity-100 transition-opacity">❯</span>
                </div>
                <div className="text-[11px] font-mono text-[var(--muted-foreground)]">{s.sub}</div>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
      {messages.map((msg, idx) => {
        if (msg.role === "user") {
          return (
            <div
              key={msg.id}
              className={`max-w-3xl mx-auto ${idx > 0 ? "pt-4 border-t border-[var(--border)]/60" : ""}`}
            >
              <div className="flex items-start gap-2.5 text-sm leading-relaxed">
                <span className="font-mono font-bold text-amber-400 select-none shrink-0 mt-0.5">❯</span>
                <div className="whitespace-pre-wrap text-[var(--foreground)] min-w-0 flex-1">{msg.content}</div>
              </div>
            </div>
          );
        }

        const isFree = msg.cost_usd === 0;
        let toolLogs: ToolLog[] = [];
        try {
          toolLogs = JSON.parse(msg.tool_logs_json || "[]");
        } catch {
          toolLogs = [];
        }

        return (
          <div key={msg.id} className="max-w-3xl mx-auto space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <HermesMascot size="md" mood="idle" />
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-semibold font-mono text-[var(--foreground)]">{msg.model_used || "Hermes"}</span>
                <span className={`px-2 py-0.5 rounded-md font-mono text-[11px] border ${isFree ? "border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)]" : "border-[var(--primary)]/30 bg-[var(--primary)]/10 text-[var(--primary)]"}`}>
                  ${msg.cost_usd.toFixed(4)}{msg.cached_pct > 0 ? ` · ${msg.cached_pct}% cached` : ""}
                </span>
              </div>
            </div>

            <div className="ml-5 pl-4 hermes-rail space-y-3">
              {toolLogs.map((log, i) => (
                <details key={i} className="rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs overflow-hidden">
                  <summary className="px-3 py-1.5 cursor-pointer font-mono text-[var(--muted-foreground)] hover:text-[var(--foreground)] flex items-center gap-2">
                    <span className="text-amber-400">▸</span>
                    <span>{log.name}</span>
                  </summary>
                  <pre className="px-3 pb-2.5 pt-1.5 border-t border-[var(--border)] font-mono text-xs text-[var(--muted-foreground)] overflow-x-auto leading-relaxed whitespace-pre-wrap">
                    {log.raw || log.summary}
                  </pre>
                </details>
              ))}

              <MarkdownContent content={msg.content} />

              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <button
                  onClick={() => onCopy(msg.content)}
                  className="px-2 py-1 rounded-md hover:bg-[var(--secondary)] text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                >
                  Copy
                </button>
                {hasTts && (
                  <button
                    onClick={() => toggleSpeak(msg.id, msg.content)}
                    className="px-2 py-1 rounded-md hover:bg-[var(--secondary)] text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  >
                    {speakingId === msg.id ? "Stop Audio" : "Read"}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}

      {sending && (
        <div className="max-w-3xl mx-auto space-y-2.5">
          <div className="flex items-center gap-2.5 text-xs">
            <HermesMascot size="md" mood={streamingThinking && !streamingText ? "thinking" : "streaming"} />
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-semibold font-mono">{streamingModel || "Hermes"}</span>
              {streamingStatus && (
                <span className="text-amber-300/90 font-mono text-[11px]">{streamingStatus}</span>
              )}
            </div>
          </div>
          <div className="ml-5 pl-4 hermes-rail space-y-2.5">
            {streamingThinking && (
              <details open className="rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs overflow-hidden">
                <summary className="px-3 py-1.5 cursor-pointer font-mono text-[var(--muted-foreground)]">
                  Thinking...
                </summary>
                <pre className="px-3 pb-2.5 pt-1.5 border-t border-[var(--border)] font-mono text-xs text-[var(--muted-foreground)] overflow-x-auto leading-relaxed whitespace-pre-wrap">
                  {streamingThinking}
                </pre>
              </details>
            )}
            {streamingText && (
              <div>
                <MarkdownContent content={streamingText} />
                <span className="stream-caret" aria-hidden="true" />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
