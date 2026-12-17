import { useEffect, useRef, useState } from "react";
import type { Approval, Message, ToolLog } from "../types";
import { MarkdownContent } from "./MarkdownContent";

interface Props {
  messages: Message[];
  sending: boolean;
  streamingText: string;
  streamingModel: string;
  streamingStatus: string;
  onStarterPrompt: (prompt: string) => void;
  onEscalate: (msgId: string) => void;
  onUndo: (msgId: string) => void;
  onFork: (msgId: string) => void;
  onApproval: (msgId: string, approve: boolean) => void;
  onCopy: (text: string) => void;
}

const STARTERS = [
  { title: "Inspect a project or repo", sub: "Frontier Code · Git workspace", prompt: "List files in my workspace and summarize the architecture." },
  { title: "Quick local answer ($0.00)", sub: "M4 Mini · Free", prompt: "Compare Unraid parity array vs mirrored NVMe ZFS pool for Docker appdata." },
  { title: "Generate an image or diagram", sub: "Image Gen · Canvas", prompt: "Generate an image of a sleek minimalist homelab server rack." },
  { title: "Research the web", sub: "Web Search + M4 Distill", prompt: "Search the web for the latest OpenRouter prompt caching pricing." }
];

export function ChatStream({
  messages,
  sending,
  streamingText,
  streamingModel,
  streamingStatus,
  onStarterPrompt,
  onEscalate,
  onUndo,
  onFork,
  onApproval,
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
          <div className="space-y-1">
            <h2 className="text-base font-semibold tracking-tight">Ready when you are.</h2>
            <p className="text-xs text-[var(--muted-foreground)]">
              Your M4 Mac Mini handles routing, memory &amp; compaction for $0.00. OpenRouter runs only when needed.
            </p>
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
        let approval: Approval | null = null;
        try {
          approval = msg.approval_json ? JSON.parse(msg.approval_json) : null;
        } catch {
          approval = null;
        }

        return (
          <div key={msg.id} className="max-w-2xl mx-auto space-y-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`w-1.5 h-1.5 rounded-full ${isFree ? "bg-[var(--success)]" : "bg-[var(--primary)]"}`} />
              <span className="font-semibold">{msg.model_used || "Loom"}</span>
              <span className={`px-2 py-0.5 rounded-full font-mono text-xs ${isFree ? "bg-[var(--success)]/15 text-[var(--success)]" : "bg-[var(--secondary)] text-[var(--muted-foreground)]"}`}>
                ${msg.cost_usd.toFixed(3)} · {isFree ? "Local $0" : `${msg.cached_pct}% cached`}
              </span>
            </div>

            <div className="pl-3.5 space-y-3">
              <div className={msg.undone ? "line-through opacity-50" : ""}>
                <MarkdownContent content={msg.content} />
              </div>

              {toolLogs.map((log, i) => (
                <details key={i} className="rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs overflow-hidden">
                  <summary className="px-3 py-1.5 cursor-pointer font-mono text-[var(--muted-foreground)] hover:text-[var(--foreground)] flex items-center gap-2">
                    <span className="text-[var(--success)]">✓</span>
                    <span>{log.name}</span>
                  </summary>
                  <pre className="px-3 pb-2.5 pt-1.5 border-t border-[var(--border)] font-mono text-xs text-[var(--muted-foreground)] overflow-x-auto leading-relaxed">
                    {log.raw || log.summary}
                  </pre>
                </details>
              ))}

              {approval && (
                approval.status === "approved" ? (
                  <div className="px-3 py-2 rounded-lg border border-[var(--success)]/35 bg-[var(--success)]/10 text-[var(--success)] text-xs font-medium">
                    ✓ Executed `{approval.command}`
                  </div>
                ) : approval.status === "cancelled" ? (
                  <div className="px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs text-[var(--muted-foreground)]">
                    Cancelled `{approval.command}`
                  </div>
                ) : (
                  <div className="p-3 rounded-xl border border-[var(--warning)]/35 bg-[var(--warning)]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-[var(--warning)]">Approval Required</div>
                      <div className="font-mono">{approval.command}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => onApproval(msg.id, true)}
                        className="px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold hover:opacity-90"
                      >
                        Approve
                      </button>
                      <button
                        onClick={() => onApproval(msg.id, false)}
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--border)] hover:opacity-90"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )
              )}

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
                <button
                  onClick={() => onFork(msg.id)}
                  className="px-2 py-1 rounded-md hover:bg-[var(--secondary)] text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                >
                  ⑂ Fork
                </button>
                {isFree && (
                  <button
                    onClick={() => onEscalate(msg.id)}
                    className="px-2.5 py-1 rounded-md border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--secondary)] text-xs font-medium"
                  >
                    ↺ Escalate to Frontier
                  </button>
                )}
                {!isFree && !msg.undone && (
                  <button
                    onClick={() => onUndo(msg.id)}
                    className="px-2.5 py-1 rounded-md border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--secondary)] text-xs font-medium"
                  >
                    ↶ Undo Turn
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
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--primary)] animate-pulse" />
            <span className="font-semibold">{streamingModel || "Loom"}</span>
            {streamingStatus && (
              <span className="text-[var(--muted-foreground)] font-mono">{streamingStatus}</span>
            )}
          </div>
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
