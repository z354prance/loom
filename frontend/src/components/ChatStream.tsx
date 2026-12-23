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
  const bottomRef = useRef<HTMLDivElement>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const hasTts = typeof window !== "undefined" && "speechSynthesis" in window;

  useEffect(() => {
    return () => {
      window.speechSynthesis?.cancel();
    };
  }, []);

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
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, sending, streamingText]);

  if (messages.length === 0) {
    return (
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        <div className="max-w-2xl mx-auto h-full flex flex-col justify-center py-8 space-y-5">
          <div className="p-4 rounded-2xl border border-[var(--border)] bg-[var(--card)]/80 bevel-panel flex flex-col sm:flex-row items-center gap-4">
            <HermesMascot size="lg" mood="idle" />
            <div className="space-y-1 text-center sm:text-left">
              <h2 className="text-base font-semibold tracking-tight">Connected to Hermes.</h2>
              <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">
                Thin UI + live /preview/ shell + OpenRouter spend tracking. Hermes owns tools, Obsidian (/vault), and Hindsight memory.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {STARTERS.map((s) => (
              <button
                key={s.title}
                onClick={() => onStarterPrompt(s.prompt)}
                className="text-left p-3.5 rounded-xl border border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)] transition-colors space-y-1 bevel-panel"
              >
                <div className="text-xs font-semibold">{s.title}</div>
                <div className="text-xs text-[var(--muted-foreground)]">{s.sub}</div>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
      {messages.map((msg) => {
        if (msg.role === "user") {
          return (
            <div key={msg.id} className="max-w-2xl mx-auto">
              <div className="px-3.5 py-2.5 rounded-r-xl user-entry text-sm leading-relaxed whitespace-pre-wrap">
                {msg.content}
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
          <div key={msg.id} className="max-w-2xl mx-auto space-y-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <HermesMascot size="sm" mood="idle" />
              <span className="font-semibold">{msg.model_used || "Hermes"}</span>
              <span className={`px-2 py-0.5 rounded-full font-mono text-xs ${isFree ? "bg-[var(--success)]/15 text-[var(--success)]" : "bg-[var(--secondary)] text-[var(--muted-foreground)]"}`}>
                ${msg.cost_usd.toFixed(4)}{msg.cached_pct > 0 ? ` · ${msg.cached_pct}% cached` : ""}
              </span>
            </div>

            <div className="pl-3.5 space-y-3">
              {toolLogs.map((log, i) => (
                <details key={i} className="rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs overflow-hidden">
                  <summary className="px-3 py-1.5 cursor-pointer font-mono text-[var(--muted-foreground)] hover:text-[var(--foreground)] flex items-center gap-2">
                    <span className="text-[var(--primary)]">▸</span>
                    <span>{log.name}</span>
                  </summary>
                  <pre className="px-3 pb-2.5 pt-1.5 border-t border-[var(--border)] font-mono text-xs text-[var(--muted-foreground)] overflow-x-auto leading-relaxed whitespace-pre-wrap">
                    {log.raw || log.summary}
                  </pre>
                </details>
              ))}

              <MarkdownContent content={msg.content} />

              <div className="flex flex-wrap items-center gap-1.5">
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
        <div className="max-w-2xl mx-auto space-y-2 pt-1">
          <div className="flex items-center gap-2 text-xs">
            <HermesMascot size="sm" mood={streamingThinking && !streamingText ? "thinking" : "streaming"} />
            <span className="font-semibold">{streamingModel || "Hermes"}</span>
            {streamingStatus && (
              <span className="text-[var(--muted-foreground)] font-mono">{streamingStatus}</span>
            )}
          </div>
          {streamingThinking && (
            <details open className="ml-3.5 rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs overflow-hidden">
              <summary className="px-3 py-1.5 cursor-pointer font-mono text-[var(--muted-foreground)]">
                Thinking...
              </summary>
              <pre className="px-3 pb-2.5 pt-1.5 border-t border-[var(--border)] font-mono text-xs text-[var(--muted-foreground)] overflow-x-auto leading-relaxed whitespace-pre-wrap">
                {streamingThinking}
              </pre>
            </details>
          )}
          {streamingText && (
            <div className="pl-3.5">
              <MarkdownContent content={streamingText} />
            </div>
          )}
        </div>
      )}
      <div ref={bottomRef} />
    </div>
  );
}
