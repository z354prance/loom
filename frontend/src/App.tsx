import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { AuthScreen } from "./components/AuthScreen";
import { CanvasPane } from "./components/CanvasPane";
import { ChatStream, inferMessageMood } from "./components/ChatStream";
import { CommandPalette, type CommandItem } from "./components/CommandPalette";
import { Composer } from "./components/Composer";
import { FileViewerModal, type ViewerTarget } from "./components/FileViewerModal";
import type { MascotMood } from "./components/HermesMascot";
import { KnowledgeModal } from "./components/KnowledgeModal";
import { ProjectMemoryModal } from "./components/ProjectMemoryModal";
import { SettingsModal, type SettingsTab } from "./components/SettingsModal";
import { Sidebar } from "./components/Sidebar";
import { TopHud } from "./components/TopHud";
import type { Attachment, LiveToolCall, Message, PendingApproval, Project, SessionArtifact, SystemStatus, Task } from "./types";

export default function App() {
  const [authState, setAuthState] = useState<{ checked: boolean; needsSetup: boolean; authenticated: boolean; role: string }>({
    checked: false,
    needsSetup: false,
    authenticated: false,
    role: "user"
  });
  const abortRef = useRef<AbortController | null>(null);
  const activeRunTaskRef = useRef<string | null>(null);
  const deltaBufRef = useRef("");
  const displayedLenRef = useRef(0);
  const thinkingBufRef = useRef("");
  const rafRef = useRef<number | null>(null);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [streamingThinking, setStreamingThinking] = useState("");
  const [streamingTools, setStreamingTools] = useState<LiveToolCall[]>([]);
  const [streamingModel, setStreamingModel] = useState("");
  const [streamingStatus, setStreamingStatus] = useState("");
  const [pendingApproval, setPendingApproval] = useState<PendingApproval | null>(null);
  const [approvalBusy, setApprovalBusy] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(window.innerWidth >= 768);
  const [canvasOpen, setCanvasOpen] = useState(false);
  const [canvasTab, setCanvasTab] = useState<"preview" | "artifacts" | "files" | "git">("preview");
  const [viewerTarget, setViewerTarget] = useState<ViewerTarget | null>(null);
  const [artifacts, setArtifacts] = useState<SessionArtifact[]>([]);
  const [queuedByTask, setQueuedByTask] = useState<Record<string, { prompt: string; attachments: Attachment[] }[]>>({});
  const [unreadTaskIds, setUnreadTaskIds] = useState<Record<string, boolean>>({});
  const [notifyEnabled, setNotifyEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("loom_notify_enabled") === "1";
    } catch {
      return false;
    }
  });
  const prevRunningRef = useRef<string[]>([]);
  const prevSendingRef = useRef(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  const [knowledgeTab, setKnowledgeTab] = useState<"obsidian" | "hindsight" | null>(null);
  const [softCap, setSoftCap] = useState<number>(0.5);
  const [dismissedCaps, setDismissedCaps] = useState<Record<string, boolean>>({});
  const [cmdOpen, setCmdOpen] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const [memoryProject, setMemoryProject] = useState<Project | null>(null);
  const [composerActive, setComposerActive] = useState(false);
  const [reaction, setReaction] = useState<{ mood: MascotMood; label: string } | null>(null);
  const [isSleepy, setIsSleepy] = useState(false);
  const pokeCountRef = useRef(0);
  const rapidPokesRef = useRef<number[]>([]);
  const reactionTimerRef = useRef<number | null>(null);
  const sleepyTimerRef = useRef<number | null>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);

  const triggerReaction = useCallback((mood: MascotMood, label: string, durationMs = 2200) => {
    setIsSleepy(false);
    setReaction({ mood, label });
    if (reactionTimerRef.current !== null) window.clearTimeout(reactionTimerRef.current);
    reactionTimerRef.current = window.setTimeout(() => setReaction(null), durationMs);
  }, []);

  const showToast = useCallback((text: string) => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, text }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 2600);
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const s = await api.status();
      setStatus(s);
    } catch {}
  }, []);

  const consumeTaskStream = useCallback(
    async (
      taskId: string,
      streamFn: (
        onEvent: (ev: { type: string; [key: string]: any }) => void,
        signal: AbortSignal
      ) => Promise<void>,
      initialStatus: string
    ) => {
      activeRunTaskRef.current = taskId;
      setSending(true);
      deltaBufRef.current = "";
      displayedLenRef.current = 0;
      thinkingBufRef.current = "";
      setStreamingText("");
      setStreamingThinking("");
      setStreamingTools([]);
      setStreamingModel("Hermes");
      setStreamingStatus(initialStatus);

      const tick = () => {
        rafRef.current = null;
        const targetLen = deltaBufRef.current.length;
        if (displayedLenRef.current < targetLen) {
          const remaining = targetLen - displayedLenRef.current;
          const step = Math.max(4, Math.ceil(remaining / 5));
          displayedLenRef.current = Math.min(targetLen, displayedLenRef.current + step);
          setStreamingText(deltaBufRef.current.slice(0, displayedLenRef.current));
        }
        setStreamingThinking(thinkingBufRef.current);
        if (displayedLenRef.current < deltaBufRef.current.length) {
          rafRef.current = window.requestAnimationFrame(tick);
        }
      };

      const scheduleFlush = () => {
        if (rafRef.current !== null) return;
        rafRef.current = window.requestAnimationFrame(tick);
      };

      const controller = new AbortController();
      abortRef.current = controller;
      let streamSucceeded = false;
      try {
        await streamFn((ev) => {
          if (ev.type === "status") {
            setStreamingStatus(ev.text || "");
          } else if (ev.type === "route") {
            setStreamingModel(ev.model || "Hermes");
            setStreamingStatus("");
          } else if (ev.type === "tool_start" && ev.name) {
            const id = String(ev.id || ev.name);
            setStreamingTools((prev) =>
              prev.some((t) => t.id === id)
                ? prev
                : [...prev, { id, name: String(ev.name), args: String(ev.args || ""), done: false }]
            );
          } else if (ev.type === "tool_update" && ev.id) {
            setStreamingTools((prev) =>
              prev.map((t) =>
                t.id === ev.id
                  ? { ...t, name: String(ev.name || t.name), args: String(ev.args ?? t.args) }
                  : t
              )
            );
          } else if (ev.type === "tool_done" && ev.id) {
            setStreamingTools((prev) =>
              prev.map((t) =>
                t.id === ev.id
                  ? {
                      ...t,
                      name: String(ev.name || t.name),
                      args: String(ev.args ?? t.args),
                      done: true,
                      duration_s: typeof ev.duration_s === "number" ? ev.duration_s : t.duration_s
                    }
                  : t
              )
            );
          } else if (ev.type === "tool" && ev.name) {
            const id = String(ev.name);
            setStreamingTools((prev) =>
              prev.some((t) => t.id === id)
                ? prev
                : [...prev, { id, name: id, args: "", done: false }]
            );
          } else if (ev.type === "thinking") {
            thinkingBufRef.current += ev.content || "";
            scheduleFlush();
          } else if (ev.type === "delta") {
            deltaBufRef.current += ev.content || "";
            scheduleFlush();
          } else if (ev.type === "approval_request") {
            setPendingApproval({
              run_id: String(ev.run_id || ""),
              request_id: String(ev.request_id || ""),
              execution_generation: ev.execution_generation,
              command: String(ev.command || ""),
              description: String(ev.description || "Approval required."),
              choices: Array.isArray(ev.choices) && ev.choices.length > 0 ? ev.choices : ["once", "session", "always", "deny"],
              timeout_s: typeof ev.timeout_s === "number" ? ev.timeout_s : undefined,
              expires_at: typeof ev.expires_at === "string" ? ev.expires_at : undefined,
              deadline_at: typeof ev.deadline_at === "number" ? ev.deadline_at : undefined
            });
            setStreamingStatus("waiting for approval…");
            triggerReaction("surprised", "approval needed!", 4000);
          } else if (ev.type === "approval_responded") {
            setPendingApproval(null);
            setStreamingStatus("continuing…");
          } else if (ev.type === "error") {
            showToast(ev.message || "Stream error");
            triggerReaction("oops", "wand misfired", 3000);
          }
        }, controller.signal);
        streamSucceeded = true;
        const [detail] = await Promise.all([
          api.getTaskDetail(taskId),
          refreshStatus()
        ]);
        if (rafRef.current !== null) {
          window.cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        deltaBufRef.current = "";
        displayedLenRef.current = 0;
        thinkingBufRef.current = "";
        setMessages(detail.messages);
        setTasks((prev) => prev.map((t) => (t.id === taskId ? detail.task : t)));
        if (detail.task.preview_url) setCanvasOpen(true);
        const lastReply = [...detail.messages].reverse().find((m) => m.role === "assistant");
        if (lastReply?.tool_logs_json) {
          try {
            const parsedLogs = JSON.parse(lastReply.tool_logs_json);
            if (Array.isArray(parsedLogs) && parsedLogs.length > 0) {
              triggerReaction("celebrate", "all done!", 2200);
            }
          } catch {}
        }
        setSending(false);
        setPendingApproval(null);
        setStreamingText("");
        setStreamingThinking("");
        setStreamingTools([]);
        setStreamingStatus("");

        for (const ms of [2000, 5500, 12000]) {
          window.setTimeout(() => {
            api.getTaskDetail(taskId).then((d) => {
              setMessages((cur) => (cur.length && cur[0]?.task_id === taskId ? d.messages : cur));
              setTasks((prev) => prev.map((t) => (t.id === taskId ? d.task : t)));
            }).catch(() => {});
            refreshStatus();
          }, ms);
        }
      } catch (err: any) {
        if (err?.name === "AbortError") {
          showToast("Generation stopped");
        } else {
          showToast(err.message || "Request failed");
        }
      } finally {
        if (rafRef.current !== null) {
          window.cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        abortRef.current = null;
        activeRunTaskRef.current = null;
        if (!streamSucceeded) {
          deltaBufRef.current = "";
          displayedLenRef.current = 0;
          thinkingBufRef.current = "";
          setSending(false);
          setPendingApproval(null);
          setStreamingText("");
          setStreamingThinking("");
          setStreamingTools([]);
          setStreamingStatus("");
        }
      }
    },
    [refreshStatus, showToast, triggerReaction]
  );

  const loadTaskDetail = useCallback(
    async (taskId: string) => {
      const detail = await api.getTaskDetail(taskId);
      setMessages(detail.messages);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? detail.task : t)));
      if (detail.task.preview_url) {
        setCanvasOpen(true);
      }
      if (detail.running && activeRunTaskRef.current !== taskId) {
        consumeTaskStream(
          taskId,
          (onEvent, signal) => api.attachStream(taskId, onEvent, signal),
          "Reattaching to active run..."
        );
      }
    },
    [consumeTaskStream]
  );

  const bootstrap = useCallback(async () => {
    const [projs, taskList, cfg] = await Promise.all([
      api.listProjects(),
      api.listTasks(),
      api.getSettings().catch(() => null),
      refreshStatus()
    ]);
    if (cfg) {
      if (typeof cfg.soft_task_cap_usd === "number") setSoftCap(cfg.soft_task_cap_usd);
    }
    setProjects(projs);
    const activeList = taskList.filter((t) => !t.archived);
    if (activeList.length > 0) {
      setTasks(taskList);
      setActiveTaskId(activeList[0].id);
      await loadTaskDetail(activeList[0].id);
    } else {
      const created = await api.createTask("New Task", null);
      setTasks([created, ...taskList]);
      setActiveTaskId(created.id);
    }
  }, [loadTaskDetail, refreshStatus]);

  useEffect(() => {
    api.authStatus().then((res) => {
      setAuthState({
        checked: true,
        needsSetup: res.needs_setup,
        authenticated: res.authenticated,
        role: res.user?.role || "user"
      });
      if (res.authenticated) bootstrap();
    });
  }, [bootstrap]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.key === "Escape") {
        setCmdOpen(false);
        setSettingsOpen(false);
        setMemoryProject(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (sleepyTimerRef.current !== null) {
      window.clearTimeout(sleepyTimerRef.current);
      sleepyTimerRef.current = null;
    }
    if (sending || compacting || composerActive || reaction) {
      setIsSleepy(false);
      return;
    }
    sleepyTimerRef.current = window.setTimeout(() => setIsSleepy(true), 90000);
    return () => {
      if (sleepyTimerRef.current !== null) window.clearTimeout(sleepyTimerRef.current);
    };
  }, [sending, compacting, composerActive, reaction, messages.length, activeTaskId]);

  useEffect(() => {
    return () => {
      if (reactionTimerRef.current !== null) window.clearTimeout(reactionTimerRef.current);
      if (sleepyTimerRef.current !== null) window.clearTimeout(sleepyTimerRef.current);
    };
  }, []);

  const handleOpenFile = useCallback((absPath: string) => {
    setViewerTarget({ type: "path", path: absPath });
  }, []);

  const handleRespondApproval = useCallback(
    async (choice: string) => {
      if (!activeTaskId || !pendingApproval) return;
      setApprovalBusy(true);
      try {
        await api.respondApproval(activeTaskId, {
          run_id: pendingApproval.run_id,
          request_id: pendingApproval.request_id,
          execution_generation: pendingApproval.execution_generation,
          choice
        });
        setPendingApproval(null);
        showToast(choice === "deny" ? "Approval denied" : `Approved (${choice})`);
      } catch (err: any) {
        const msg = String(err?.message || "Approval failed");
        if (/expired|409/i.test(msg)) {
          setPendingApproval(null);
          showToast("This prompt expired");
        } else {
          showToast(msg);
        }
      } finally {
        setApprovalBusy(false);
      }
    },
    [activeTaskId, pendingApproval, showToast]
  );

  const handleDismissApproval = useCallback(() => {
    // Fail closed: dismissing always denies
    handleRespondApproval("deny");
  }, [handleRespondApproval]);

  const handleToggleNotify = useCallback(() => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      showToast("Browser notifications not supported");
      return;
    }
    if (notifyEnabled) {
      setNotifyEnabled(false);
      try { window.localStorage.setItem("loom_notify_enabled", "0"); } catch {}
      showToast("Notifications disabled");
      return;
    }
    if (Notification.permission === "granted") {
      setNotifyEnabled(true);
      try { window.localStorage.setItem("loom_notify_enabled", "1"); } catch {}
      showToast("Notifications enabled");
    } else if (Notification.permission !== "denied") {
      Notification.requestPermission().then((perm) => {
        if (perm === "granted") {
          setNotifyEnabled(true);
          try { window.localStorage.setItem("loom_notify_enabled", "1"); } catch {}
          showToast("Notifications enabled");
        } else {
          showToast("Notification permission denied");
        }
      });
    } else {
      showToast("Notifications blocked in browser settings");
    }
  }, [notifyEnabled, showToast]);

  // Detect background runs finishing -> unread dot + optional browser Notification
  useEffect(() => {
    const current = status?.running_task_ids || [];
    const prev = prevRunningRef.current;
    const finished = prev.filter((id) => !current.includes(id));
    prevRunningRef.current = current;
    if (finished.length === 0) return;
    for (const id of finished) {
      const isViewing = id === activeTaskId && !document.hidden;
      if (!isViewing) {
        setUnreadTaskIds((u) => ({ ...u, [id]: true }));
        if (notifyEnabled && typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
          const title = tasks.find((t) => t.id === id)?.title || "Task";
          try {
            new Notification("Loom · Run finished", { body: title });
          } catch {}
        }
      }
    }
  }, [status?.running_task_ids, activeTaskId, notifyEnabled, tasks]);

  // Poll /api/status faster while runs are active
  useEffect(() => {
    if (!authState.authenticated) return;
    const activeCount = status?.running_count || 0;
    const intervalMs = activeCount > 0 || sending ? 5000 : 20000;
    const id = window.setInterval(() => {
      refreshStatus();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [authState.authenticated, status?.running_count, sending, refreshStatus]);

  const handleEditMessage = useCallback(
    async (msgId: string, prompt: string) => {
      if (!activeTaskId || sending) return;
      await consumeTaskStream(
        activeTaskId,
        (onEvent, signal) => api.editMessageStream(activeTaskId, msgId, prompt, onEvent, signal),
        "Re-running edited prompt..."
      );
    },
    [activeTaskId, sending, consumeTaskStream]
  );

  const handleRegenerate = useCallback(
    async (msgId: string) => {
      if (!activeTaskId || sending) return;
      await consumeTaskStream(
        activeTaskId,
        (onEvent, signal) => api.regenerateMessageStream(activeTaskId, msgId, onEvent, signal),
        "Regenerating reply..."
      );
    },
    [activeTaskId, sending, consumeTaskStream]
  );

  const handleForkMessage = useCallback(
    async (msgId: string) => {
      if (!activeTaskId) return;
      try {
        const branched = await api.forkTask(activeTaskId, msgId);
        setTasks((prev) => [branched, ...prev]);
        setActiveTaskId(branched.id);
        await loadTaskDetail(branched.id);
        showToast(`Branched → ${branched.title}`);
      } catch (err: any) {
        showToast(err.message || "Failed to fork chat");
      }
    },
    [activeTaskId, loadTaskDetail, showToast]
  );

  const handleQueuePrompt = useCallback(
    (prompt: string, attachments: Attachment[]) => {
      if (!activeTaskId) return;
      setQueuedByTask((prev) => ({
        ...prev,
        [activeTaskId]: [...(prev[activeTaskId] || []), { prompt, attachments }]
      }));
      showToast("Prompt queued for next turn");
    },
    [activeTaskId, showToast]
  );

  const handleRemoveQueued = useCallback(
    (idx: number) => {
      if (!activeTaskId) return;
      setQueuedByTask((prev) => ({
        ...prev,
        [activeTaskId]: (prev[activeTaskId] || []).filter((_, i) => i !== idx)
      }));
    },
    [activeTaskId]
  );

  useEffect(() => {
    const wasSending = prevSendingRef.current;
    prevSendingRef.current = sending;
    if (wasSending && !sending && activeTaskId) {
      const q = queuedByTask[activeTaskId] || [];
      if (q.length > 0) {
        const [next, ...rest] = q;
        setQueuedByTask((prev) => ({ ...prev, [activeTaskId]: rest }));
        window.setTimeout(() => {
          handleSend(next.prompt, next.attachments);
        }, 120);
      }
    }
  });

  useEffect(() => {
    if (!activeTaskId || !authState.authenticated) {
      setArtifacts([]);
      return;
    }
    api.listTaskArtifacts(activeTaskId).then(setArtifacts).catch(() => setArtifacts([]));
  }, [activeTaskId, sending, authState.authenticated]);

  if (!authState.checked) {
    return <div className="h-full flex items-center justify-center text-xs text-[var(--muted-foreground)]">Loading Loom...</div>;
  }

  if (!authState.authenticated) {
    return (
      <AuthScreen
        needsSetup={authState.needsSetup}
        onSuccess={() => {
          api.authStatus().then((res) => {
            setAuthState({
              checked: true,
              needsSetup: false,
              authenticated: true,
              role: res.user?.role || "admin"
            });
            bootstrap();
          });
        }}
      />
    );
  }

  const activeTask = tasks.find((t) => t.id === activeTaskId) || null;
  const activeProject = activeTask?.project_id
    ? projects.find((p) => p.id === activeTask.project_id) || null
    : null;

  // Estimate active context tokens since the last compaction divider
  let lastCompactIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].model_used === "compacted") {
      lastCompactIdx = i;
      break;
    }
  }
  const activeWindowMsgs = lastCompactIdx >= 0 ? messages.slice(lastCompactIdx + 1) : messages;
  const summaryChars = activeTask?.compacted_summary?.length || 0;
  const contextTokens = Math.round(
    (activeWindowMsgs.reduce((acc, m) => acc + (m.content?.length || 0), 0) + summaryChars) / 4
  );

  let lastReplyMood: MascotMood = "idle";
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "assistant" && m.model_used !== "compacted") {
      let lastTools: { name?: string }[] = [];
      try {
        lastTools = JSON.parse(m.tool_logs_json || "[]");
      } catch {
        lastTools = [];
      }
      const callCount = lastTools.filter((l) => l.name !== "thinking").length;
      lastReplyMood = inferMessageMood(m.content, callCount);
      break;
    }
  }

  const activeTool = (() => {
    if (!sending) return null;
    const tool = [...streamingTools].reverse().find((t) => !t.done);
    if (!tool) return null;
    const nameLower = tool.name.toLowerCase();
    const haystack = `${tool.name} ${tool.args}`.toLowerCase();
    if (/hindsight|retain|recall|reflect/.test(haystack)) {
      const label = /retain|save|store|write/.test(nameLower)
        ? "saving memory…"
        : /reflect/.test(nameLower)
          ? "reflecting…"
          : "recalling memory…";
      return { mood: "cast-hindsight" as MascotMood, label };
    }
    if (/obsidian|\/vault|working-memory/.test(haystack)) {
      const label = /write|edit|patch|create|append|update|save/.test(nameLower)
        ? "scribing note…"
        : "reading vault…";
      return { mood: "cast-obsidian" as MascotMood, label };
    }
    return { mood: "working" as MascotMood, label: "working…" };
  })();

  const streamingPhase: "idle" | "thinking" | "working" | "streaming" = !sending
    ? "idle"
    : activeTool
      ? "working"
      : !streamingText
        ? "thinking"
        : "streaming";

  let companionMood: MascotMood = lastReplyMood;
  let companionLabel = "";
  if (reaction) {
    companionMood = reaction.mood;
    companionLabel = reaction.label;
  } else if (compacting) {
    companionMood = "cast-sync";
    companionLabel = "syncing memory…";
  } else if (sending) {
    if (activeTool) {
      companionMood = activeTool.mood;
      companionLabel = activeTool.label;
    } else if (/compact/i.test(streamingStatus)) {
      companionMood = "cast-sync";
      companionLabel = "syncing memory…";
    } else if (/obsidian/i.test(streamingStatus)) {
      companionMood = "cast-obsidian";
      companionLabel = "reading vault…";
    } else if (/hindsight/i.test(streamingStatus)) {
      companionMood = "cast-hindsight";
      companionLabel = "recalling memory…";
    } else {
      companionMood = streamingPhase === "idle" ? "thinking" : streamingPhase;
      companionLabel =
        streamingPhase === "working"
          ? "working…"
          : streamingPhase === "streaming"
            ? "replying…"
            : "thinking…";
    }
  } else if (composerActive) {
    companionMood = "listening";
    companionLabel = "listening";
  } else if (isSleepy) {
    companionMood = "sleepy";
    companionLabel = "zzz…";
  }

  function handlePokeCompanion() {
    if (isSleepy) {
      triggerReaction("surprised", "oh! ready", 2000);
      return;
    }

    const now = Date.now();
    rapidPokesRef.current = [...rapidPokesRef.current.filter((t) => now - t < 2500), now];
    if (rapidPokesRef.current.length >= 3) {
      rapidPokesRef.current = [];
      const annoyed = ["hey, watch the velvet!", "careful, it's loaded!", "easy on the wand!"];
      triggerReaction("oops", annoyed[pokeCountRef.current % annoyed.length], 2400);
      pokeCountRef.current += 1;
      return;
    }

    const whispers = [
      "at your service",
      "wand's warmed up",
      "granting wishes",
      "what's the play?",
      "let's make magic",
      "bibbidi-bobbidi-build",
    ];
    const msg =
      contextTokens > 16000
        ? "want to /compact?"
        : whispers[pokeCountRef.current % whispers.length];
    pokeCountRef.current += 1;
    triggerReaction("happy", msg, 2200);
  }

  function handleCelebrateCompanion() {
    rapidPokesRef.current = [];
    triggerReaction("celebrate", "ta-da! ✨", 2200);
  }

  async function handleCompact(saveToProject = false) {
    if (!activeTaskId || sending || compacting) return;
    setCompacting(true);
    try {
      const res = await api.compactTask(activeTaskId, saveToProject);
      await loadTaskDetail(activeTaskId);
      if (res.project_memory !== undefined && activeTask?.project_id) {
        setProjects((prev) =>
          prev.map((p) =>
            p.id === activeTask.project_id
              ? { ...p, shared_memory: res.project_memory }
              : p
          )
        );
      }
      showToast(`Compacted ~${res.before_tokens} → ~${res.after_tokens} tok`);
      triggerReaction("celebrate", "fresh memory!", 2600);
    } catch (err: any) {
      showToast(err?.message || "Compact failed");
    } finally {
      setCompacting(false);
    }
  }

  async function handleNewTask(projectId: string | null = null) {
    const created = await api.createTask("New Task", projectId);
    setTasks((prev) => [created, ...prev]);
    setActiveTaskId(created.id);
    setMessages([]);
    setCanvasOpen(false);
    await loadTaskDetail(created.id);
  }

  async function handleArchiveTask(taskId: string, archived: boolean) {
    const updated = await api.updateTask(taskId, { archived });
    const nextTasks = tasks.map((t) => (t.id === taskId ? updated : t));
    setTasks(nextTasks);
    showToast(archived ? "Chat archived" : "Chat restored");
    if (archived && activeTaskId === taskId) {
      const nextActive = nextTasks.find((t) => !t.archived);
      if (nextActive) {
        setActiveTaskId(nextActive.id);
        await loadTaskDetail(nextActive.id);
      } else {
        await handleNewTask(null);
      }
    }
  }

  async function handleDeleteTask(taskId: string) {
    await api.deleteTask(taskId);
    const remaining = tasks.filter((t) => t.id !== taskId);
    setTasks(remaining);
    showToast("Chat deleted");
    if (activeTaskId === taskId) {
      const nextActive = remaining.find((t) => !t.archived);
      if (nextActive) {
        setActiveTaskId(nextActive.id);
        await loadTaskDetail(nextActive.id);
      } else {
        await handleNewTask(null);
      }
    }
  }

  async function handleSend(prompt: string, attachments: Attachment[] = []) {
    if (!activeTaskId) return;
    const attSuffix = attachments.length > 0 ? `\n\n[Attached: ${attachments.map((a) => a.filename).join(", ")}]` : "";
    const optimistic: Message = {
      id: `opt-${Date.now()}`,
      task_id: activeTaskId,
      role: "user",
      content: prompt + attSuffix,
      model_used: "",
      cost_usd: 0,
      cached_pct: 0,
      tool_logs_json: "[]",
      undone: 0,
      created_at: new Date().toISOString()
    };
    setMessages((prev) => [...prev, optimistic]);
    await consumeTaskStream(
      activeTaskId,
      (onEvent, signal) =>
        api.streamMessage(activeTaskId, prompt, "", attachments, onEvent, signal),
      "Connecting to Hermes..."
    );
  }

  function exportMarkdown() {
    if (!activeTask) return;
    const lines = [`# ${activeTask.title}`, `Cost: $${activeTask.total_cost_usd.toFixed(4)}`, ""];
    for (const m of messages) {
      if (m.undone) continue;
      lines.push(m.role === "user" ? `## You\n\n${m.content}\n` : `## ${m.model_used || "Hermes"} ($${m.cost_usd.toFixed(4)})\n\n${m.content}\n`);
    }
    const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeTask.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "loom-chat"}.md`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Exported chat to Markdown");
  }

  const commands: CommandItem[] = [
    { label: "New Task", hint: "Task", run: () => handleNewTask(null) },
    { label: "Compact Current Session (/compact)", hint: "Tokens", run: () => handleCompact(false) },
    ...(activeProject
      ? [
          {
            label: `Compact & Save to ${activeProject.name} Memory`,
            hint: "Memory",
            run: () => handleCompact(true)
          },
          {
            label: `Edit ${activeProject.name} Shared Memory`,
            hint: "Memory",
            run: () => setMemoryProject(activeProject)
          }
        ]
      : []),
    { label: "Open Obsidian Vault", hint: "Vault", run: () => setKnowledgeTab("obsidian") },
    { label: "Open Hindsight Memories", hint: "Memory", run: () => setKnowledgeTab("hindsight") },
    { label: "Toggle Live Preview Pane", hint: "Preview", run: () => setCanvasOpen((v) => !v) },
    { label: "Export Chat to Markdown (.md)", hint: "Export", run: exportMarkdown },
    { label: "Open Spend & Cache Savings", hint: "Analytics", run: () => { setSettingsTab("analytics"); setSettingsOpen(true); } },
    { label: "Open Connection Settings", hint: "Settings", run: () => { setSettingsTab("general"); setSettingsOpen(true); } }
  ];

  return (
    <div className="h-full flex flex-col overflow-hidden ambient-glow">
      <TopHud
        activeTask={activeTask}
        activeProject={activeProject}
        canvasOpen={canvasOpen}
        canExport={messages.length > 0}
        artifactCount={artifacts.length}
        runningCount={status?.running_count || 0}
        notifyEnabled={notifyEnabled}
        onToggleNotify={
          typeof window !== "undefined" && "Notification" in window ? handleToggleNotify : undefined
        }
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onToggleCanvas={() => {
          setCanvasTab("preview");
          setCanvasOpen((v) => !v);
        }}
        onOpenPreview={() => {
          setCanvasTab("preview");
          setCanvasOpen(true);
        }}
        onOpenArtifacts={() => {
          setCanvasTab("artifacts");
          setCanvasOpen(true);
        }}
        onOpenProjectMemory={(p) => setMemoryProject(p)}
        onExport={exportMarkdown}
        onOpenSettings={() => { setSettingsTab("general"); setSettingsOpen(true); }}
        onOpenCmd={() => setCmdOpen(true)}
      />

      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        <Sidebar
          open={sidebarOpen}
          tasks={tasks}
          projects={projects}
          activeTaskId={activeTaskId}
          status={status}
          runningTaskIds={status?.running_task_ids || []}
          unreadTaskIds={unreadTaskIds}
          onSelectTask={(id) => {
            setUnreadTaskIds((u) => {
              if (!u[id]) return u;
              const next = { ...u };
              delete next[id];
              return next;
            });
            setActiveTaskId(id);
            loadTaskDetail(id);
            if (window.innerWidth < 768) setSidebarOpen(false);
          }}
          onNewTask={handleNewTask}
          onRenameTask={async (id, title) => {
            const updated = await api.updateTask(id, { title });
            setTasks((prev) => prev.map((t) => (t.id === id ? updated : t)));
            showToast("Task renamed");
          }}
          onMoveTask={async (id, projectId) => {
            const updated = await api.updateTask(id, { project_id: projectId });
            setTasks((prev) => prev.map((t) => (t.id === id ? updated : t)));
            if (id === activeTaskId) await loadTaskDetail(id);
            const targetName = projectId ? projects.find((p) => p.id === projectId)?.name || "Project" : "Chats";
            showToast(`Moved to ${targetName}`);
          }}
          onArchiveTask={handleArchiveTask}
          onDeleteTask={handleDeleteTask}
          onCreateProject={async (name, repoUrl) => {
            const p = await api.createProject(name, repoUrl);
            setProjects((prev) => [p as any, ...prev]);
            showToast(`Project '${p.name}' created`);
          }}
          onDeleteProject={async (id) => {
            await api.deleteProject(id);
            setProjects((prev) => prev.filter((p) => p.id !== id));
            showToast("Project deleted");
          }}
          onOpenProjectMemory={(p) => setMemoryProject(p)}
          onOpenKnowledge={(tab) => {
            setKnowledgeTab(tab);
            if (window.innerWidth < 768) setSidebarOpen(false);
          }}
          onClose={() => setSidebarOpen(false)}
        />

        <main className="flex-1 flex flex-col min-w-0 relative">
          <ChatStream
            taskId={activeTaskId}
            messages={messages}
            sending={sending}
            streamingText={streamingText}
            streamingThinking={streamingThinking}
            streamingTools={streamingTools}
            streamingModel={streamingModel}
            streamingStatus={streamingStatus}
            activeProject={activeProject}
            companionMood={companionMood}
            companionLabel={companionLabel}
            onPokeCompanion={handlePokeCompanion}
            onDoubleClickCompanion={handleCelebrateCompanion}
            onCopy={(txt) => {
              navigator.clipboard?.writeText(txt);
              showToast("Copied to clipboard");
              triggerReaction("happy", "copied!", 1600);
            }}
            onOpenFile={handleOpenFile}
            onEditMessage={handleEditMessage}
            onRegenerate={handleRegenerate}
            onFork={handleForkMessage}
            pendingApproval={pendingApproval}
            approvalBusy={approvalBusy}
            onRespondApproval={handleRespondApproval}
            onDismissApproval={handleDismissApproval}
          />

          {activeTask && activeTask.total_cost_usd >= softCap && !dismissedCaps[activeTask.id] && (
            <div className="max-w-3xl mx-auto w-full px-4 sm:px-6 pb-2">
              <div className="px-3.5 py-2 rounded-xl border border-[var(--warning)]/40 bg-[var(--warning)]/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[var(--warning)] font-medium">
                  Task spend (${activeTask.total_cost_usd.toFixed(3)}) reached your ${softCap.toFixed(2)} alert
                </span>
                <button
                  onClick={() => setDismissedCaps((prev) => ({ ...prev, [activeTask.id]: true }))}
                  className="px-2 py-1 rounded-md border border-[var(--border)] bg-[var(--card)]"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          <Composer
            sending={sending}
            compacting={compacting}
            status={status}
            activeTask={activeTask}
            contextTokens={contextTokens}
            showMobileCompanion={messages.length > 0 || sending}
            companionMood={companionMood}
            companionLabel={companionLabel}
            onPokeCompanion={handlePokeCompanion}
            onDoubleClickCompanion={handleCelebrateCompanion}
            onSend={handleSend}
            onQueuePrompt={handleQueuePrompt}
            queuedPrompts={activeTaskId ? queuedByTask[activeTaskId] || [] : []}
            onRemoveQueued={handleRemoveQueued}
            onStop={() => {
              if (activeTaskId) {
                api.stopTask(activeTaskId).catch(() => {});
              }
              abortRef.current?.abort();
              triggerReaction("oops", "spell halted", 2000);
            }}
            onCompact={() => handleCompact(false)}
            onInputActivityChange={setComposerActive}
            onOpenAnalytics={() => { setSettingsTab("analytics"); setSettingsOpen(true); }}
            onOpenCmd={() => setCmdOpen(true)}
            onUpload={async (file) => {
              if (!activeTaskId) return null;
              const res = await api.uploadFile(activeTaskId, file);
              showToast(`Attached ${res.filename}`);
              triggerReaction("surprised", "ooh, got it!", 2200);
              return { filename: res.filename, kind: res.kind, media_url: res.media_url };
            }}
          />
        </main>

        <CanvasPane
          open={canvasOpen}
          taskId={activeTaskId}
          canvasJson={activeTask?.canvas_json || '{"type":"none"}'}
          previewUrl={activeTask?.preview_url || ""}
          artifacts={artifacts}
          initialTab={canvasTab}
          onOpenArtifact={(artifact) => setViewerTarget({ type: "artifact", artifact })}
          onPreviewChanged={(updatedTask) => {
            setTasks((prev) => prev.map((t) => (t.id === updatedTask.id ? updatedTask : t)));
          }}
          onClose={() => setCanvasOpen(false)}
          onToast={showToast}
        />
      </div>

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        isAdmin={authState.role === "admin"}
        status={status}
        onClose={() => setSettingsOpen(false)}
        onToast={showToast}
        onRefreshStatus={refreshStatus}
        onCapChanged={setSoftCap}
        onLogout={async () => {
          await api.logout();
          setSettingsOpen(false);
          setAuthState({ checked: true, needsSetup: false, authenticated: false, role: "user" });
        }}
      />

      <CommandPalette
        open={cmdOpen}
        commands={commands}
        onSelectTask={(id) => {
          setActiveTaskId(id);
          loadTaskDetail(id);
        }}
        onClose={() => setCmdOpen(false)}
      />

      <ProjectMemoryModal
        project={memoryProject}
        onSave={async (projectId, sharedMemory) => {
          await api.updateProjectMemory(projectId, sharedMemory);
          setProjects((prev) =>
            prev.map((p) =>
              p.id === projectId ? { ...p, shared_memory: sharedMemory } : p
            )
          );
          showToast("Project memory saved");
        }}
        onClose={() => setMemoryProject(null)}
      />

      <KnowledgeModal
        tab={knowledgeTab}
        onChangeTab={setKnowledgeTab}
        onClose={() => setKnowledgeTab(null)}
        onToast={showToast}
      />

      <FileViewerModal
        target={viewerTarget}
        onOpenPath={handleOpenFile}
        onClose={() => setViewerTarget(null)}
        onToast={showToast}
      />

      <div className="fixed top-12 right-4 z-50 space-y-2 pointer-events-none">
        {toasts.map((t) => (
          <div key={t.id} className="px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--card)] bevel-panel text-xs font-medium flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--success)]" />
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
