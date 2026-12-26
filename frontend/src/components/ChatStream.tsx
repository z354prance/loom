import { useEffect, useRef, useState } from "react";
import type { LiveToolCall, Message, Project, SystemStatus, ToolLog } from "../types";
import { HermesMascot, type MascotMood } from "./HermesMascot";
import { MarkdownContent } from "./MarkdownContent";

const OOPS_RE =
  /\b(error|failed|couldn't|could not|unable to|sorry|can't|cannot|denied|timed out)\b/i;

function inferMessageMood(content: string, toolCount: number): MascotMood {
  const head = content.trim().slice(0, 160);
  if (!head || OOPS_RE.test(head)) return "oops";
  if (toolCount > 0) return "happy";
  return "idle";
}

interface Props {
  messages: Message[];
  sending: boolean;
  streamingText: string;
  streamingThinking?: string;
  streamingTools?: LiveToolCall[];
  streamingModel: string;
  streamingStatus: string;
  status: SystemStatus | null;
  activeProject: Project | null;
  onStarterPrompt: (prompt: string) => void;
  onCopy: (text: string) => void;
}

const STARTERS = [
  { label: "Recall from Hindsight", prompt: "What do you remember about my homelab setup and Obsidian vault?" },
  { label: "Save a note to Obsidian", prompt: "Create a quick scratch note in /vault/ideas.md for my next homelab project." },
  { label: "Build & preview an app", prompt: "Scaffold a small web dashboard and tell me what port the dev server runs on." },
  { label: "Generate an image", prompt: "Generate an image of a sleek minimalist homelab server rack." }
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
  status,
  activeProject,
  onStarterPrompt,
  onCopy
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const hasTts = typeof window !== "undefined" && "speechSynthesis" in window;

  useEffect(() => {
    return () => {
      window.speechSynthesis?.cancel();
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    isNearBottomRef.current = nearBottom;
    setShowScrollBtn(!nearBottom);
  }

  function jumpToBottom() {
    const el = scrollRef.current;
    if (!el) return;
    isNearBottomRef.current = true;
    setShowScrollBtn(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }

  function handleCopyClick(msgId: string, content: string) {
    onCopy(content);
    setCopiedId(msgId);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId((cur) => (cur === msgId ? null : cur));
    }, 1800);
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
    const mainModel = status?.hermes.default_model?.split("/").pop() || "hermes-agent";
    const localModel = status?.m4_mini.model || "qwen3.5-9b-mlx";
    const localOk = status?.m4_mini.online ?? false;
    const hasMem = !!(activeProject?.shared_memory && activeProject.shared_memory.trim());

    return (
      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-5 sm:px-8 py-8">
        <div className="max-w-3xl space-y-5">
          <div className="border border-amber-500/45 bg-[#040404] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#1f1f1f]">
              <div className="flex items-center gap-3">
                <HermesMascot size="lg" mood="idle" />
                <div className="space-y-1">
                  <div className="text-xs font-bold tracking-wider text-amber-400">
                    HERMES AGENT · {activeProject ? activeProject.name.toUpperCase() : "READY"}
                  </div>
                  <div className="text-[11px] text-[#737373]">
                    {activeProject
                      ? hasMem
                        ? "shared project memory loaded on first turn"
                        : "no shared project memory yet ([mem] to add)"
                      : "stateful session · hindsight memory · obsidian /vault"}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs leading-6">
              <div>
                <div className="text-amber-400">▸ Model</div>
                <div className="pl-3 text-[#e5e5e5]">{mainModel}</div>
                <div className="pl-3 text-[#737373]">
                  local: {localModel} ({localOk ? `${status?.m4_mini.latency_ms ?? 0}ms` : "offline"})
                </div>
              </div>
              <div>
                <div className="text-amber-400">▸ Connected</div>
                <div className="pl-3 text-[#d4d4d4]">
                  <span className="text-[#34d399]">●</span> hindsight mcp
                </div>
                <div className="pl-3 text-[#d4d4d4]">
                  <span className="text-[#34d399]">●</span> obsidian /vault
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-[#1f1f1f] text-[11px] text-[#737373]">
              commands: <span className="text-[#e5e5e5]">/compact</span> ·{" "}
              <span className="text-[#e5e5e5]">/review</span> ·{" "}
              <span className="text-[#e5e5e5]">/summarize</span> ·{" "}
              <span className="text-[#e5e5e5]">/vault</span> ·{" "}
              <span className="text-[#e5e5e5]">⌘K</span>
            </div>
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="text-[11px] uppercase tracking-wider text-[#666666]">quick start</div>
            {STARTERS.map((s) => (
              <button
                key={s.label}
                onClick={() => onStarterPrompt(s.prompt)}
                className="w-full text-left px-2 py-1.5 hover:bg-white/[0.04] flex items-center gap-2 transition-colors group"
              >
                <span className="text-amber-400">❯</span>
                <span className="text-[#d4d4d4] group-hover:text-white">{s.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex-1 min-h-0 flex flex-col">
      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-5 sm:px-8 py-6 space-y-5">
        {messages.map((msg, idx) => {
          if (msg.role === "user") {
            return (
              <div
                key={msg.id}
                className={`max-w-3xl ${idx > 0 ? "pt-4 border-t border-[#161616]" : ""}`}
              >
                <div className="flex items-start gap-2.5 text-sm leading-relaxed">
                  <span className="font-bold text-amber-400 select-none shrink-0">❯</span>
                  <div className="whitespace-pre-wrap text-white min-w-0 flex-1">{msg.content}</div>
                </div>
              </div>
            );
          }

          let toolLogs: ToolLog[] = [];
          try {
            toolLogs = JSON.parse(msg.tool_logs_json || "[]");
          } catch {
            toolLogs = [];
          }

          if (msg.model_used === "compacted") {
            const label = toolLogs[0]?.summary || "context reset";
            return (
              <div key={msg.id} className="max-w-3xl py-2">
                <details className="group text-[11px] text-[#737373]">
                  <summary className="list-none cursor-pointer flex items-center gap-2 select-none hover:text-amber-400 transition-colors [&::-webkit-details-marker]:hidden">
                    <span className="flex-1 border-t border-[#1f1f1f]" />
                    <span className="shrink-0">
                      compacted ({label}) · fresh context <span className="inline-block transition-transform group-open:rotate-90">▸</span>
                    </span>
                    <span className="flex-1 border-t border-[#1f1f1f]" />
                  </summary>
                  <div className="mt-2 p-3 border border-[#1f1f1f] bg-[#050505] text-xs text-[#a3a3a3]">
                    <MarkdownContent content={msg.content} />
                  </div>
                </details>
              </div>
            );
          }

          const isSettling = msg.cost_usd <= 0 && Date.now() - new Date(msg.created_at).getTime() < 20000;
          const callTools = toolLogs.filter((l) => l.name !== "thinking");
          const thinkingLogs = toolLogs.filter((l) => l.name === "thinking");
          const msgMood = inferMessageMood(msg.content, callTools.length);
          const thinkingToks = thinkingLogs.reduce(
            (sum, l) => sum + approxTokens(l.raw || l.summary || ""),
            0
          );

          return (
            <div key={msg.id} className="max-w-3xl space-y-2.5">
              {/* Compact ASCII Tool Tree */}
              {(callTools.length > 0 || thinkingLogs.length > 0) && (
                <div className="pl-1 space-y-0.5 text-xs text-[#a3a3a3]">
                  {callTools.length > 0 && (
                    <details open className="group">
                      <summary className="list-none cursor-pointer text-amber-400 hover:text-amber-300 select-none [&::-webkit-details-marker]:hidden">
                        └─ <span className="inline-block transition-transform group-open:rotate-90">▸</span> Tool calls ({callTools.length})
                      </summary>
                      <div className="pl-4 space-y-0.5 mt-0.5">
                        {callTools.map((log, i) => {
                          const isLast = i === callTools.length - 1 && thinkingLogs.length === 0;
                          const dur = typeof log.duration_s === "number" ? ` (${log.duration_s.toFixed(1)}s)` : "";
                          return (
                            <div key={i} className="truncate">
                              <span className="text-amber-500">{isLast ? "└─ ●" : "├─ ●"}</span>{" "}
                              <span className="text-[#e5e5e5]">{formatToolName(log.name)}</span>
                              {log.summary && <span className="text-[#737373]"> {log.summary}</span>}
                              {dur && <span className="text-[#525252]">{dur}</span>}
                            </div>
                          );
                        })}
                      </div>
                    </details>
                  )}

                  {thinkingLogs.map((log, i) => {
                    const body = log.raw || log.summary || "";
                    return (
                      <details key={i} className="group pl-4">
                        <summary className="list-none cursor-pointer text-[#666666] hover:text-[#a3a3a3] select-none [&::-webkit-details-marker]:hidden">
                          ├─ <span className="inline-block transition-transform group-open:rotate-90">▸</span> Thinking ~{approxTokens(body)} tokens
                        </summary>
                        <pre className="mt-1 pl-3 border-l border-[#1f1f1f] max-h-56 overflow-y-auto text-[11px] text-[#737373] whitespace-pre-wrap leading-relaxed">
                          {body}
                        </pre>
                      </details>
                    );
                  })}

                  <div className="pl-4 text-[#f59e0b]/90 text-[11px]">
                    └─ Σ {thinkingToks > 0 ? `~${thinkingToks} thought · ` : ""}
                    {isSettling ? "settling…" : `$${msg.cost_usd.toFixed(4)}`}
                    {msg.cached_pct > 0 ? ` · ${msg.cached_pct}% cached` : ""}
                  </div>
                </div>
              )}

              {/* Left-rail Hermes Response */}
              <div className="border-l-2 border-amber-500/55 pl-3.5 space-y-2.5">
                <MarkdownContent content={msg.content} />

                <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px] text-[#666666]">
                  <span className="inline-flex items-center gap-1.5">
                    <HermesMascot size="sm" mood={msgMood} />
                    <span>{msg.model_used || "hermes"}</span>
                    {callTools.length === 0 && thinkingLogs.length === 0 && (
                      <span className="text-amber-500/80">
                        · {isSettling ? "settling…" : `$${msg.cost_usd.toFixed(4)}`}
                      </span>
                    )}
                  </span>
                  <button
                    onClick={() => handleCopyClick(msg.id, msg.content)}
                    className={`transition-colors ${
                      copiedId === msg.id ? "text-[#34d399]" : "hover:text-[#e5e5e5]"
                    }`}
                  >
                    {copiedId === msg.id ? "[copied ✓]" : "[copy]"}
                  </button>
                  {hasTts && (
                    <button
                      onClick={() => toggleSpeak(msg.id, msg.content)}
                      className="hover:text-[#e5e5e5] transition-colors"
                    >
                      {speakingId === msg.id ? "[stop]" : "[read]"}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {sending && (
          <div className="max-w-3xl space-y-2.5">
            <div className="flex items-center gap-2 text-xs text-[#a3a3a3]">
              <HermesMascot
                size="sm"
                mood={
                  streamingTools.some((t) => !t.done)
                    ? "working"
                    : !streamingText
                      ? "thinking"
                      : "streaming"
                }
              />
              <span className="text-[#e5e5e5]">{streamingModel || "hermes"}</span>
              {streamingStatus && <span className="text-amber-400">{streamingStatus}</span>}
            </div>

            {streamingTools.length > 0 && (
              <div className="pl-1 space-y-0.5 text-xs text-[#a3a3a3]">
                <div className="text-amber-400">└─ ▾ Tool calls ({streamingTools.length})</div>
                <div className="pl-4 space-y-0.5">
                  {streamingTools.map((t, i) => (
                    <div key={t.id} className="truncate">
                      <span className={`text-amber-500 ${t.done ? "" : "animate-pulse"}`}>
                        {i === streamingTools.length - 1 ? "└─ ●" : "├─ ●"}
                      </span>{" "}
                      <span className="text-[#e5e5e5]">{formatToolName(t.name)}</span>
                      {t.args && <span className="text-[#737373]"> {t.args}</span>}
                      {typeof t.duration_s === "number" && (
                        <span className="text-[#525252]"> ({t.duration_s.toFixed(1)}s)</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border-l-2 border-amber-500/75 pl-3.5">
              {streamingText ? (
                <div className="relative">
                  <MarkdownContent content={streamingText} />
                  <span className="stream-caret" />
                </div>
              ) : (
                <span className="text-xs text-[#737373]">
                  {streamingThinking ? "thinking…" : "connecting…"}
                  <span className="stream-caret" />
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {showScrollBtn && (
        <button
          onClick={jumpToBottom}
          className="absolute bottom-3 left-1/2 -translate-x-1/2 px-2.5 py-1 border border-[#1f1f1f] bg-[#050505] hover:border-amber-500/50 text-[11px] text-[#e5e5e5] transition-colors z-10"
        >
          ↓ latest
        </button>
      )}
    </div>
  );
}
