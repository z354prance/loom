import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { LiveToolCall, Message, PendingApproval, Project, ToolLog } from "../types";
import { HermesMascot, type MascotMood } from "./HermesMascot";
import { MarkdownContent } from "./MarkdownContent";

const OOPS_RE =
  /\b(error|failed|couldn't|could not|unable to|sorry|can't|cannot|denied|timed out)\b/i;

export function inferMessageMood(content: string, _toolCount: number): MascotMood {
  const head = content.trim().slice(0, 160);
  if (!head || OOPS_RE.test(head)) return "oops";
  return "idle";
}

export function inferRouteTier(model: string): {
  tier: "local" | "escalated" | "general";
  label: string;
  badgeClass: string;
} | null {
  const m = (model || "").trim().toLowerCase();
  if (!m || m === "compacted" || m === "hermes" || m === "hermes-agent") return null;
  if (/qwen|local|omlx|ollama|llama|mistral|mlx/.test(m)) {
    return {
      tier: "local",
      label: "local-maintenance",
      badgeClass: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
    };
  }
  if (/sonnet|opus|claude|gpt-5|o3|o4|reasoning|pro\b/.test(m)) {
    return {
      tier: "escalated",
      label: "escalated",
      badgeClass: "border-amber-500/40 bg-amber-500/10 text-amber-300"
    };
  }
  return {
    tier: "general",
    label: "general",
    badgeClass: "border-cyan-500/40 bg-cyan-500/10 text-cyan-300"
  };
}

interface Props {
  taskId: string | null;
  messages: Message[];
  sending: boolean;
  streamingText: string;
  streamingThinking?: string;
  streamingTools?: LiveToolCall[];
  streamingModel: string;
  streamingStatus: string;
  activeProject: Project | null;
  companionMood: MascotMood;
  companionLabel?: string;
  onPokeCompanion?: () => void;
  onDoubleClickCompanion?: () => void;
  onCopy: (text: string) => void;
  onOpenFile?: (absPath: string) => void;
  onEditMessage?: (msgId: string, prompt: string) => void;
  onRegenerate?: (msgId: string) => void;
  onFork?: (msgId: string) => void;
  pendingApproval?: PendingApproval | null;
  approvalBusy?: boolean;
  onRespondApproval?: (choice: string) => void;
  onDismissApproval?: () => void;
}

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
  taskId,
  messages,
  sending,
  streamingText,
  streamingThinking,
  streamingTools = [],
  streamingModel,
  streamingStatus,
  activeProject,
  companionMood,
  companionLabel = "",
  onPokeCompanion,
  onDoubleClickCompanion,
  onCopy,
  onOpenFile,
  onEditMessage,
  onRegenerate,
  onFork,
  pendingApproval = null,
  approvalBusy = false,
  onRespondApproval,
  onDismissApproval
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastUserMsgRef = useRef<HTMLDivElement>(null);
  const prevLenRef = useRef(messages.length);
  const scrolledTaskRef = useRef<string | null>(null);
  const emptyMascotRef = useRef<HTMLDivElement>(null);
  const companionRef = useRef<HTMLDivElement>(null);
  const lastEmptyRectRef = useRef<DOMRect | null>(null);
  const wasEmptyRef = useRef(messages.length === 0 && !sending);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [liveThinkingOpen, setLiveThinkingOpen] = useState(false);
  const [approvalNowS, setApprovalNowS] = useState(() => Date.now() / 1000);
  const [showScrollBtn, setShowScrollBtn] = useState(false);

  useEffect(() => {
    if (!pendingApproval?.deadline_at) return;
    setApprovalNowS(Date.now() / 1000);
    const id = window.setInterval(() => setApprovalNowS(Date.now() / 1000), 1000);
    return () => window.clearInterval(id);
  }, [pendingApproval?.deadline_at, pendingApproval?.request_id]);
  const [justOpened, setJustOpened] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const hasTts = typeof window !== "undefined" && "speechSynthesis" in window;

  const isEmpty = messages.length === 0 && !sending;

  useEffect(() => {
    if (!isEmpty) return;
    const capture = () => {
      if (emptyMascotRef.current) {
        lastEmptyRectRef.current = emptyMascotRef.current.getBoundingClientRect();
      }
    };
    capture();
    window.addEventListener("resize", capture);
    return () => window.removeEventListener("resize", capture);
  }, [isEmpty]);

  useLayoutEffect(() => {
    let openTimer: number | undefined;
    let clearStyleTimer: number | undefined;

    if (wasEmptyRef.current && !isEmpty) {
      setJustOpened(true);
      openTimer = window.setTimeout(() => setJustOpened(false), 900);

      const prevRect = lastEmptyRectRef.current;
      const el = companionRef.current;
      if (prevRect && el) {
        const curRect = el.getBoundingClientRect();
        const dx = prevRect.left - curRect.left;
        const dy = prevRect.top - curRect.top;
        el.style.transition = "none";
        el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
        el.getBoundingClientRect();
        window.requestAnimationFrame(() => {
          el.style.transition = "transform 620ms cubic-bezier(0.22, 1, 0.36, 1)";
          el.style.transform = "translate3d(0, 0, 0)";
        });
        clearStyleTimer = window.setTimeout(() => {
          el.style.transition = "";
          el.style.transform = "";
        }, 660);
      }
    }

    wasEmptyRef.current = isEmpty;

    return () => {
      if (openTimer !== undefined) window.clearTimeout(openTimer);
      if (clearStyleTimer !== undefined) window.clearTimeout(clearStyleTimer);
    };
  }, [isEmpty]);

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
    setShowScrollBtn(!nearBottom);
  }

  function jumpToBottom() {
    const el = scrollRef.current;
    if (!el) return;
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

  const firstMsgTaskId = messages[0]?.task_id;

  // Scroll to the most recent message once when opening or switching into an existing chat
  useEffect(() => {
    const el = scrollRef.current;
    if (!taskId || messages.length === 0 || firstMsgTaskId !== taskId || !el) return;
    if (scrolledTaskRef.current !== taskId) {
      scrolledTaskRef.current = taskId;
      window.requestAnimationFrame(() => {
        el.scrollTop = el.scrollHeight;
        setShowScrollBtn(false);
        window.requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight;
          setShowScrollBtn(false);
        });
      });
    }
  }, [taskId, messages.length, firstMsgTaskId]);

  // Scroll your new prompt to the top so you can read Hermes's answer from the beginning
  useEffect(() => {
    const last = messages[messages.length - 1];
    const grew = messages.length > prevLenRef.current;
    prevLenRef.current = messages.length;
    if (grew && last?.role === "user" && lastUserMsgRef.current) {
      window.requestAnimationFrame(() => {
        lastUserMsgRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }, [messages.length, messages]);

  // Don't yank scroll downward while streaming; just show the "↓ latest" button when content overflows
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !sending) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    setShowScrollBtn(!nearBottom);
  }, [sending, streamingText, streamingThinking, streamingTools.length]);

  if (isEmpty) {
    const hasMem = !!(activeProject?.shared_memory && activeProject.shared_memory.trim());

    return (
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-5 sm:px-8 flex flex-col items-center justify-center"
      >
        <div className="flex flex-col items-center text-center gap-3">
          <div ref={emptyMascotRef}>
            <HermesMascot
              size="lg"
              mood={companionMood}
              onClick={onPokeCompanion}
              onDoubleClick={onDoubleClickCompanion}
              title="Fairy Godfather · click or double-click"
            />
          </div>
          <div className="text-xs tracking-wider text-[#737373]">
            {activeProject ? (
              <>
                <span className="text-amber-400">hermes</span>
                <span className="text-[#525252]"> · </span>
                <span className="text-[#d4d4d4]">{activeProject.name}</span>
              </>
            ) : (
              <span className="text-[#737373]">hermes</span>
            )}
          </div>
          {hasMem && (
            <div className="text-[11px] text-[#525252]">shared memory loaded</div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex-1 min-h-0 flex flex-col">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        style={{ overflowAnchor: "none", scrollbarGutter: "stable" }}
        className="flex-1 overflow-y-auto px-4 sm:px-8 py-4 sm:py-6"
      >
        <div className="max-w-4xl mx-auto w-full flex items-start gap-2 sm:gap-3">
          {/* Sticky top-left Fairy Godfather companion (168px, matches empty state) */}
          <div className="hidden sm:flex flex-col items-center gap-1.5 shrink-0 sticky top-2 pt-1 w-[148px] select-none z-20">
            <div ref={companionRef} aria-live="polite">
              <HermesMascot
                size="lg"
                mood={companionMood}
                onClick={onPokeCompanion}
                onDoubleClick={onDoubleClickCompanion}
                title={`Fairy Godfather (${companionMood}) · click or double-click`}
              />
            </div>
            <span className="text-xs tracking-wider text-center leading-tight max-w-[148px] text-[#9ca3af]">
              {companionLabel || (
                <span className="text-[#8a8a8a]">{companionMood}</span>
              )}
            </span>
          </div>

          {/* Thought-bubble connector dots */}
          <div className="hidden sm:flex items-center gap-1.5 shrink-0 sticky top-11 pt-1 select-none" aria-hidden="true">
            <span
              className={`w-2 h-2 rounded-full border border-amber-500/45 bg-[#040404] ${
                justOpened ? "thought-dot-1" : ""
              }`}
            />
            <span
              className={`w-3 h-3 rounded-full border border-amber-500/45 bg-[#040404] -mt-2 ${
                justOpened ? "thought-dot-2" : ""
              }`}
            />
          </div>

          {/* Chat framed as Hermes's thought bubble */}
          <div
            className={`flex-1 min-w-0 border border-[#1f1f1f] bg-[#040404] rounded-2xl p-5 sm:p-6 space-y-5 ${
              justOpened ? "thought-bubble-open" : ""
            }`}
          >
        {messages.map((msg, idx) => {
          if (msg.role === "user") {
            const isLastUser = idx >= messages.length - 2;
            const isEditing = editingMsgId === msg.id;
            return (
              <div
                key={msg.id}
                ref={isLastUser ? lastUserMsgRef : undefined}
                className={`max-w-3xl mx-auto w-full scroll-mt-6 group ${idx > 0 ? "pt-4 border-t border-[#161616]" : ""}`}
              >
                <div className="flex items-start gap-2.5 text-sm leading-relaxed">
                  <span className="font-bold text-amber-400 select-none shrink-0">❯</span>
                  {isEditing ? (
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <textarea
                        autoFocus
                        rows={3}
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setEditingMsgId(null);
                          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && editingText.trim()) {
                            onEditMessage?.(msg.id, editingText.trim());
                            setEditingMsgId(null);
                          }
                        }}
                        className="w-full bg-[#0a0a0a] border border-amber-500/50 p-2 text-sm text-white focus:outline-none resize-y"
                      />
                      <div className="flex items-center gap-2 text-[11px]">
                        <button
                          onClick={() => {
                            if (editingText.trim()) {
                              onEditMessage?.(msg.id, editingText.trim());
                              setEditingMsgId(null);
                            }
                          }}
                          className="text-amber-400 hover:text-amber-300"
                        >
                          [run]
                        </button>
                        <button
                          onClick={() => setEditingMsgId(null)}
                          className="text-[#737373] hover:text-white"
                        >
                          [cancel]
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="whitespace-pre-wrap text-white min-w-0 flex-1">{msg.content}</div>
                  )}
                </div>
                {!sending && !isEditing && (onEditMessage || onFork) && (
                  <div className="flex items-center gap-2.5 pl-5 pt-1 text-xs text-[#8a8a8a] opacity-90 group-hover:opacity-100">
                    {onEditMessage && (
                      <button
                        aria-label="Edit message and rerun from here"
                        onClick={() => {
                          setEditingMsgId(msg.id);
                          setEditingText(msg.content);
                        }}
                        className="hover:text-[#e5e5e5] transition-colors"
                      >
                        [edit]
                      </button>
                    )}
                    {onFork && (
                      <button
                        aria-label="Fork conversation from this message"
                        onClick={() => onFork(msg.id)}
                        className="hover:text-[#e5e5e5] transition-colors"
                      >
                        [fork]
                      </button>
                    )}
                  </div>
                )}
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
            const displayLabel = /^(auto-)?compacted/i.test(label) ? label : `compacted (${label})`;
            return (
              <div key={msg.id} className="max-w-3xl mx-auto w-full py-2 min-w-0">
                <details className="group text-[11px] text-[#737373]">
                  <summary className="list-none cursor-pointer flex items-center justify-center gap-2 select-none hover:text-amber-400 transition-colors [&::-webkit-details-marker]:hidden min-w-0">
                    <span className="hidden sm:block flex-1 border-t border-[#1f1f1f]" />
                    <span className="min-w-0 text-center break-words leading-snug">
                      {displayLabel} · fresh context{" "}
                      <span className="inline-block transition-transform group-open:rotate-90">▸</span>
                    </span>
                    <span className="hidden sm:block flex-1 border-t border-[#1f1f1f]" />
                  </summary>
                  <div className="mt-2 p-3 border border-[#1f1f1f] bg-[#050505] text-xs text-[#a3a3a3] overflow-x-auto">
                    <MarkdownContent content={msg.content} onOpenFile={onOpenFile} />
                  </div>
                </details>
              </div>
            );
          }

          const isSettling = msg.cost_usd <= 0 && Date.now() - new Date(msg.created_at).getTime() < 20000;
          const callTools = toolLogs.filter((l) => l.name !== "thinking");
          const thinkingLogs = toolLogs.filter((l) => l.name === "thinking");
          const thinkingToks = thinkingLogs.reduce(
            (sum, l) => sum + approxTokens(l.raw || l.summary || ""),
            0
          );

          return (
            <div key={msg.id} className="max-w-3xl mx-auto w-full space-y-2.5">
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

                  {thinkingToks > 0 && (
                    <div className="pl-4 text-[#737373] text-[11px]">
                      └─ Σ ~{thinkingToks} thought tok
                    </div>
                  )}
                </div>
              )}

              {/* Left-rail Hermes Response */}
              <div className="border-l-2 border-amber-500/55 pl-3.5 space-y-2.5">
                <MarkdownContent content={msg.content} onOpenFile={onOpenFile} />

                <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs text-[#9ca3af]">
                  <span className="inline-flex items-center gap-1.5 flex-wrap">
                    <span>{msg.model_used || "hermes"}</span>
                    {(() => {
                      const tier = inferRouteTier(msg.model_used || "");
                      return tier ? (
                        <span className={`px-1.5 py-0.5 border text-[11px] leading-none ${tier.badgeClass}`}>
                          {tier.label}
                        </span>
                      ) : null;
                    })()}
                    <span className="text-amber-400 tabular-nums">
                      · {isSettling ? "settling…" : `$${msg.cost_usd.toFixed(4)}`}
                    </span>
                    {msg.cached_pct > 0 && (
                      <span className="text-[#34d399] tabular-nums">
                        · {msg.cached_pct}% cached
                      </span>
                    )}
                  </span>
                  <button
                    aria-label={copiedId === msg.id ? "Copied reply" : "Copy reply"}
                    onClick={() => handleCopyClick(msg.id, msg.content)}
                    className={`transition-colors ${
                      copiedId === msg.id ? "text-[#34d399]" : "hover:text-[#e5e5e5]"
                    }`}
                  >
                    {copiedId === msg.id ? "[copied ✓]" : "[copy]"}
                  </button>
                  {hasTts && (
                    <button
                      aria-label={speakingId === msg.id ? "Stop reading reply aloud" : "Read reply aloud"}
                      onClick={() => toggleSpeak(msg.id, msg.content)}
                      className="hover:text-[#e5e5e5] transition-colors"
                    >
                      {speakingId === msg.id ? "[stop]" : "[read]"}
                    </button>
                  )}
                  {!sending && onRegenerate && (
                    <button
                      aria-label="Regenerate reply"
                      onClick={() => onRegenerate(msg.id)}
                      className="hover:text-amber-300 transition-colors"
                    >
                      [regen]
                    </button>
                  )}
                  {!sending && onFork && (
                    <button
                      aria-label="Fork conversation from this reply"
                      onClick={() => onFork(msg.id)}
                      className="hover:text-[#e5e5e5] transition-colors"
                    >
                      [fork]
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {sending && (
          <div className="max-w-3xl mx-auto w-full space-y-2.5 min-h-[65vh]">
            <div className="flex items-center gap-2 text-xs text-[#a3a3a3] min-w-0 h-5">
              <span className="text-[#e5e5e5] shrink-0">{streamingModel || "hermes"}</span>
              {streamingStatus && <span className="text-amber-400 truncate min-w-0">{streamingStatus}</span>}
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

            {streamingThinking && (
              <div className="pl-1 text-xs text-[#a3a3a3]">
                <button
                  type="button"
                  onClick={() => setLiveThinkingOpen((v) => !v)}
                  className="text-[#737373] hover:text-[#e5e5e5] transition-colors flex items-center gap-1"
                >
                  <span>{liveThinkingOpen ? "▾" : "▸"}</span>
                  <span>Thinking ~{approxTokens(streamingThinking)} tokens</span>
                </button>
                {liveThinkingOpen && (
                  <pre className="mt-1 p-2.5 border border-[#1f1f1f] bg-[#070707] text-[11px] text-[#a3a3a3] whitespace-pre-wrap break-words max-h-48 overflow-y-auto leading-relaxed font-mono">
                    {streamingThinking}
                  </pre>
                )}
              </div>
            )}

            {pendingApproval && onRespondApproval && (
              <div
                role="alertdialog"
                aria-label="Hermes approval required"
                className="p-3.5 border border-amber-500/60 bg-amber-500/[0.08] space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-amber-300 tracking-wide uppercase">
                      Approval Required
                    </span>
                    {pendingApproval.deadline_at && (() => {
                      const left = Math.max(0, Math.ceil(pendingApproval.deadline_at - approvalNowS));
                      return (
                        <span className={`tabular-nums text-[11px] ${left <= 10 ? "text-rose-300" : "text-[#9ca3af]"}`}>
                          {left > 0 ? `${left}s left` : "expired"}
                        </span>
                      );
                    })()}
                  </div>
                  {onDismissApproval && (
                    <button
                      type="button"
                      disabled={approvalBusy}
                      aria-label="Dismiss and deny approval request"
                      onClick={onDismissApproval}
                      className="text-[#9ca3af] hover:text-rose-300 disabled:opacity-40"
                    >
                      [dismiss / deny]
                    </button>
                  )}
                </div>
                <div className="text-[#e5e5e5] leading-relaxed">
                  {pendingApproval.description}
                </div>
                {pendingApproval.command && (
                  <pre className="p-2.5 border border-[#2a2a2a] bg-[#050505] font-mono text-xs text-amber-200 whitespace-pre-wrap break-all">
                    {pendingApproval.command}
                  </pre>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {pendingApproval.choices.map((choice) => {
                    const isDeny = choice.toLowerCase() === "deny";
                    return (
                      <button
                        key={choice}
                        type="button"
                        disabled={approvalBusy}
                        aria-label={`Respond ${choice} to approval prompt`}
                        onClick={() => onRespondApproval(choice)}
                        className={`px-2.5 py-1 border font-semibold transition-colors disabled:opacity-40 ${
                          isDeny
                            ? "border-rose-500/60 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                            : "border-amber-500/60 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                        }`}
                      >
                        [{choice}]
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="border-l-2 border-amber-500/75 pl-3.5">
              {streamingText ? (
                <div className="relative">
                  <MarkdownContent content={streamingText} onOpenFile={onOpenFile} isStreaming />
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
        </div>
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
