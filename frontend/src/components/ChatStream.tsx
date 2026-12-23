import { useEffect, useRef, useState } from "react";
import type { LiveToolCall, Message, ToolLog } from "../types";
import { HermesMascot, type MascotMood } from "./HermesMascot";

const OOPS_RE =
  /\b(error|failed|couldn't|could not|unable to|sorry|can't|cannot|denied|timed out)\b/i;

function inferMessageMood(content: string, toolCount: number): MascotMood {
  const head = content.trim().slice(0, 160);
  if (!head || OOPS_RE.test(head)) return "oops";
  if (toolCount > 0) return "happy";
  return "idle";
}
import { MarkdownContent } from "./MarkdownContent";

interface Props {
  messages: Message[];
  sending: boolean;
  streamingText: string;
  streamingThinking?: string;
  streamingTools?: LiveToolCall[];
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

function approxTokens(text: string): number {
  return Math.max(1, Math.round(text.length / 4));
}

function formatToolName(raw: string): string {
  const s = raw.trim();
  if (s.startsWith("mcp__")) {
    const parts = s.slice(5).split("__").filter(Boolean);
    if (parts.length >= 2) {
      const server = parts[0].replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
      const tool = parts.slice(1).join(" ").replace(/[-_]+/g, " ");
      return `${server} · ${tool}`;
    }
  }
  return s.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function ChatStream({
  messages,
  sending,
  streamingText,
  streamingThinking,
  streamingTools = [],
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
  }, [sending, streamingText, streamingThinking, streamingTools.length]);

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
        const createdMs = Date.parse(msg.created_at || "");
        const isSettling = isFree && Number.isFinite(createdMs) && Date.now() - createdMs < 15000;
        let toolLogs: ToolLog[] = [];
        try {
          toolLogs = JSON.parse(msg.tool_logs_json || "[]");
        } catch {
          toolLogs = [];
        }

        const callTools = toolLogs.filter((l) => l.name !== "thinking");
        const thinkingLogs = toolLogs.filter((l) => l.name === "thinking");
        const msgMood = inferMessageMood(msg.content, callTools.length);

        return (
          <div key={msg.id} className="max-w-3xl mx-auto space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <HermesMascot size="md" mood={msgMood} />
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-semibold font-mono text-[var(--foreground)]">{msg.model_used || "Hermes"}</span>
                <span className={`px-2 py-0.5 rounded-md font-mono text-[11px] border ${isFree ? "border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)]" : "border-[var(--primary)]/30 bg-[var(--primary)]/10 text-[var(--primary)]"}`}>
                  {isSettling ? "settling…" : `$${msg.cost_usd.toFixed(4)}`}{msg.cached_pct > 0 ? ` · ${msg.cached_pct}% cached` : ""}
                </span>
              </div>
            </div>

            <div className="ml-5 pl-4 hermes-rail space-y-3">
              <div className="space-y-1.5">
                {callTools.length > 0 && (
                  <details open className="group text-[11px] font-mono">
                    <summary className="list-none cursor-pointer inline-flex items-center gap-1.5 text-[var(--primary)]/90 hover:text-[var(--primary)] select-none transition-colors [&::-webkit-details-marker]:hidden">
                      <span className="inline-block transition-transform group-open:rotate-90">▸</span>
                      <span>Tool calls ({callTools.length})</span>
                    </summary>
                    <div className="mt-1 pl-3 ml-1.5 border-l border-[var(--primary)]/35 space-y-1.5 text-[11px]">
                      {callTools.map((log, i) => {
                        const meta = [
                          log.summary ? log.summary : "",
                          typeof log.duration_s === "number" ? `(${log.duration_s.toFixed(1)}s)` : ""
                        ].filter(Boolean).join(" ");
                        return (
                          <div key={i} className="space-y-0.5">
                            <div className="flex items-center gap-1.5 text-[var(--foreground)]/90">
                              <span className="text-[var(--primary)] text-[9px]">●</span>
                              <span className="truncate">{formatToolName(log.name)}</span>
                            </div>
                            {meta && (
                              <div className="pl-3.5 text-[var(--muted-foreground)] truncate flex items-center gap-1">
                                <span className="text-[var(--primary)]/50">└─</span>
                                <span className="truncate">{meta}</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </details>
                )}
                {thinkingLogs.map((log, i) => {
                  const body = log.raw || log.summary || "";
                  return (
                    <details key={i} className="group text-[11px] font-mono">
                      <summary className="list-none cursor-pointer inline-flex items-center gap-1.5 text-[var(--muted-foreground)] hover:text-[var(--foreground)] select-none transition-colors [&::-webkit-details-marker]:hidden">
                        <span className="text-[var(--primary)]/80 inline-block transition-transform group-open:rotate-90">▸</span>
                        <span>Thinking</span>
                        <span className="text-[var(--muted-foreground)]/70">· ~{approxTokens(body)} tok</span>
                      </summary>
                      <pre className="mt-1.5 max-h-56 overflow-y-auto pl-3 ml-1.5 border-l border-[var(--border)] text-[11px] font-mono text-[var(--muted-foreground)] whitespace-pre-wrap leading-relaxed">
                        {body}
                      </pre>
                    </details>
                  );
                })}
              </div>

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
            <HermesMascot
              size="md"
              mood={
                streamingTools.some((t) => !t.done)
                  ? "working"
                  : !streamingText
                    ? "thinking"
                    : "streaming"
              }
            />
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-semibold font-mono">{streamingModel || "Hermes"}</span>
              {streamingStatus && (
                <span className="text-amber-300/90 font-mono text-[11px]">{streamingStatus}</span>
              )}
            </div>
          </div>
          <div className="ml-5 pl-4 hermes-rail space-y-2.5">
            {streamingTools.length > 0 && (
              <details open className="group text-[11px] font-mono">
                <summary className="list-none cursor-pointer inline-flex items-center gap-1.5 text-[var(--primary)]/90 hover:text-[var(--primary)] select-none transition-colors [&::-webkit-details-marker]:hidden">
                  <span className="inline-block transition-transform group-open:rotate-90">▸</span>
                  <span>Tool calls ({streamingTools.length})</span>
                </summary>
                <div className="mt-1 pl-3 ml-1.5 border-l border-[var(--primary)]/35 space-y-1.5 text-[11px]">
                  {streamingTools.map((t) => {
                    const meta = [
                      t.args ? t.args : "",
                      typeof t.duration_s === "number" ? `(${t.duration_s.toFixed(1)}s)` : ""
                    ].filter(Boolean).join(" ");
                    return (
                      <div key={t.id} className="space-y-0.5">
                        <div className="flex items-center gap-1.5 text-[var(--foreground)]/90">
                          <span className={`text-[var(--primary)] text-[9px] ${t.done ? "" : "animate-pulse"}`}>●</span>
                          <span className="truncate">{formatToolName(t.name)}</span>
                        </div>
                        {meta && (
                          <div className="pl-3.5 text-[var(--muted-foreground)] truncate flex items-center gap-1">
                            <span className="text-[var(--primary)]/50">└─</span>
                            <span className="truncate">{meta}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </details>
            )}
            {streamingThinking && (
              <details className="group text-[11px] font-mono">
                <summary className="list-none cursor-pointer inline-flex items-center gap-1.5 text-[var(--muted-foreground)] hover:text-[var(--foreground)] select-none transition-colors [&::-webkit-details-marker]:hidden">
                  <span className="text-[var(--primary)]/80 inline-block transition-transform group-open:rotate-90">▸</span>
                  {!streamingText && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--primary)] animate-pulse" />
                  )}
                  <span>{streamingText ? "Thought" : "Thinking…"}</span>
                  <span className="text-[var(--muted-foreground)]/70">· ~{approxTokens(streamingThinking)} tok</span>
                </summary>
                <pre className="mt-1.5 max-h-56 overflow-y-auto pl-3 ml-1.5 border-l border-[var(--border)] text-[11px] font-mono text-[var(--muted-foreground)] whitespace-pre-wrap leading-relaxed">
                  {streamingThinking}
                </pre>
              </details>
            )}
            {!streamingText && !streamingThinking && streamingTools.length === 0 && (
              <div className="inline-flex items-center gap-2 text-xs font-mono text-[var(--muted-foreground)] py-0.5">
                <span className="inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--primary)] animate-pulse" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--primary)]/70 animate-pulse [animation-delay:150ms]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--primary)]/45 animate-pulse [animation-delay:300ms]" />
                </span>
                <span>{streamingStatus || "Hermes is working…"}</span>
              </div>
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
