import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { AuthScreen } from "./components/AuthScreen";
import { CanvasPane } from "./components/CanvasPane";
import { ChatStream } from "./components/ChatStream";
import { CommandPalette, type CommandItem } from "./components/CommandPalette";
import { Composer } from "./components/Composer";
import { ProjectMemoryModal } from "./components/ProjectMemoryModal";
import { SettingsModal, type SettingsTab } from "./components/SettingsModal";
import { Sidebar } from "./components/Sidebar";
import { TopHud } from "./components/TopHud";
import { XrayDrawer, type XrayTab } from "./components/XrayDrawer";
import type { AgentProfile, Attachment, MemoryCard, Message, ModeId, Project, SystemStatus, Task, TokenBreakdown } from "./types";

const DEFAULT_TOKENS: TokenBreakdown = { system: 420, memories: 0, summary: 0, recent: 0 };

export default function App() {
  const [authState, setAuthState] = useState<{ checked: boolean; needsSetup: boolean; authenticated: boolean; role: string }>({
    checked: false,
    needsSetup: false,
    authenticated: false,
    role: "user"
  });
  const abortRef = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [tokens, setTokens] = useState<TokenBreakdown>(DEFAULT_TOKENS);
  const [xrayMemories, setXrayMemories] = useState<MemoryCard[]>([]);
  const [summary, setSummary] = useState("");
  const [mode, setMode] = useState<ModeId>("auto");
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [agentId, setAgentId] = useState<string>("general");
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [streamingModel, setStreamingModel] = useState("");
  const [streamingStatus, setStreamingStatus] = useState("");

  const [sidebarOpen, setSidebarOpen] = useState(window.innerWidth >= 768);
  const [canvasOpen, setCanvasOpen] = useState(false);
  const [xrayOpen, setXrayOpen] = useState(false);
  const [xrayTab, setXrayTab] = useState<XrayTab>("xray");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  const [memoryProject, setMemoryProject] = useState<Project | null>(null);
  const [softCap, setSoftCap] = useState<number>(0.5);
  const [dismissedCaps, setDismissedCaps] = useState<Record<string, boolean>>({});
  const [cmdOpen, setCmdOpen] = useState(false);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);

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

  const loadTaskDetail = useCallback(async (taskId: string) => {
    const detail = await api.getTaskDetail(taskId);
    setMessages(detail.messages);
    setTokens(detail.xray.tokens);
    setXrayMemories(detail.xray.memories);
    setSummary(detail.xray.summary);
    setTasks((prev) => prev.map((t) => (t.id === taskId ? detail.task : t)));
    try {
      const c = JSON.parse(detail.task.canvas_json || '{"type":"none"}');
      if (c.type && c.type !== "none") setCanvasOpen(true);
    } catch {}
  }, []);

  const bootstrap = useCallback(async () => {
    const [projs, taskList, cfg, agentList] = await Promise.all([
      api.listProjects(),
      api.listTasks(),
      api.getSettings().catch(() => null),
      api.listAgents().catch(() => []),
      refreshStatus()
    ]);
    setAgents(agentList);
    if (cfg && typeof cfg.soft_task_cap_usd === "number") {
      setSoftCap(cfg.soft_task_cap_usd);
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
        setXrayOpen(false);
        setSettingsOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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
    setSending(true);
    setStreamingText("");
    setStreamingModel("Loom");
    setStreamingStatus("Routing...");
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
      approval_json: null,
      undone: 0,
      created_at: new Date().toISOString()
    };
    setMessages((prev) => [...prev, optimistic]);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await api.streamMessage(
        activeTaskId,
        prompt,
        mode,
        attachments,
        (ev) => {
          if (ev.type === "status") {
            setStreamingStatus(ev.text || "");
          } else if (ev.type === "route") {
            setStreamingModel(ev.model || "Loom");
            setStreamingStatus("");
          } else if (ev.type === "delta") {
            setStreamingText((prev) => prev + (ev.content || ""));
          } else if (ev.type === "error") {
            showToast(ev.message || "Stream error");
          }
        },
        controller.signal,
        agentId
      );
      await Promise.all([loadTaskDetail(activeTaskId), refreshStatus()]);
    } catch (err: any) {
      if (err?.name === "AbortError") {
        showToast("Generation stopped");
      } else {
        showToast(err.message || "Request failed");
      }
    } finally {
      abortRef.current = null;
      setSending(false);
      setStreamingText("");
      setStreamingStatus("");
    }
  }

  function exportMarkdown() {
    if (!activeTask) return;
    const lines = [`# ${activeTask.title}`, `Cost: $${activeTask.total_cost_usd.toFixed(4)}`, ""];
    for (const m of messages) {
      if (m.undone) continue;
      lines.push(m.role === "user" ? `## You\n\n${m.content}\n` : `## ${m.model_used || "Loom"} ($${m.cost_usd.toFixed(4)})\n\n${m.content}\n`);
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
    { label: "Export Chat to Markdown (.md)", hint: "Export", run: exportMarkdown },
    { label: "Open Context X-Ray & Memory", hint: "Inspector", run: () => { setXrayTab("xray"); setXrayOpen(true); } },
    { label: "Open Full Memory Bank", hint: "Memory", run: () => { setXrayTab("all"); setXrayOpen(true); } },
    {
      label: "Compact Context on M4 Mini ($0.00)",
      hint: "Save Tokens",
      run: async () => {
        if (!activeTaskId) return;
        await api.compactTask(activeTaskId);
        await loadTaskDetail(activeTaskId);
        showToast("Compacted context on M4 Mini ($0.00)");
      }
    },
    { label: "Switch Mode → M4 Local ($0)", hint: "Mode", run: () => { setMode("local"); showToast("Mode: M4 Local ($0)"); } },
    { label: "Switch Mode → Frontier Code", hint: "Mode", run: () => { setMode("frontier"); showToast("Mode: Code"); } },
    { label: "Toggle Canvas", hint: "View", run: () => setCanvasOpen((v) => !v) },
    { label: "Open Spend & Cache Savings", hint: "Analytics", run: () => { setSettingsTab("analytics"); setSettingsOpen(true); } },
    { label: "Open Settings & Model Tiers", hint: "Settings", run: () => { setSettingsTab("general"); setSettingsOpen(true); } }
  ];

  return (
    <div className="h-full flex flex-col overflow-hidden ambient-glow">
      <TopHud
        status={status}
        activeTask={activeTask}
        tokens={tokens}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onToggleCanvas={() => setCanvasOpen((v) => !v)}
        onOpenXray={() => { setXrayTab("xray"); setXrayOpen(true); }}
        onOpenAnalytics={() => { setSettingsTab("analytics"); setSettingsOpen(true); }}
        onOpenSettings={() => { setSettingsTab("general"); setSettingsOpen(true); }}
        onOpenCmd={() => setCmdOpen(true)}
      />

      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        <Sidebar
          open={sidebarOpen}
          tasks={tasks}
          projects={projects}
          activeTaskId={activeTaskId}
          memoryCount={status?.memory_count ?? 0}
          onSelectTask={(id) => {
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
            const targetName = projectId ? projects.find((p) => p.id === projectId)?.name || "Project" : "Quick Tasks";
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
          onOpenXray={() => { setXrayTab("all"); setXrayOpen(true); }}
        />

        <main className="flex-1 flex flex-col min-w-0 relative">
          <div className="shrink-0 px-5 py-2 border-b border-[var(--border)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-sm font-semibold truncate">{activeTask?.title || "Loom"}</h1>
              {activeTask?.project_id && (() => {
                const proj = projects.find((p) => p.id === activeTask.project_id);
                if (!proj) return null;
                return (
                  <button
                    onClick={() => setMemoryProject(proj)}
                    title="View or edit shared project memory"
                    className="px-2 py-0.5 rounded-full border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--secondary)] text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)] shrink-0"
                  >
                    {proj.name} · Shared Memory
                  </button>
                );
              })()}
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <span className="text-xs font-mono text-[var(--muted-foreground)] truncate hidden sm:block">
                {activeTask?.route_label || "Auto · Ready"}
              </span>
              {messages.length > 0 && (
                <button
                  onClick={exportMarkdown}
                  title="Export chat as Markdown"
                  className="px-2 py-0.5 rounded border border-[var(--border)] hover:bg-[var(--secondary)] text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                >
                  Export .md
                </button>
              )}
            </div>
          </div>

          <ChatStream
            messages={messages}
            sending={sending}
            streamingText={streamingText}
            streamingModel={streamingModel}
            streamingStatus={streamingStatus}
            onStarterPrompt={handleSend}
            onEscalate={async (msgId) => {
              if (!activeTaskId) return;
              setSending(true);
              try {
                await api.escalateMessage(activeTaskId, msgId);
                await Promise.all([loadTaskDetail(activeTaskId), refreshStatus()]);
              } finally {
                setSending(false);
              }
            }}
            onUndo={async (msgId) => {
              if (!activeTaskId) return;
              await api.undoMessage(activeTaskId, msgId);
              await loadTaskDetail(activeTaskId);
              showToast("Reverted turn checkpoint");
            }}
            onFork={async (msgId) => {
              if (!activeTaskId) return;
              const forked = await api.forkMessage(activeTaskId, msgId);
              setTasks((prev) => [forked, ...prev]);
              setActiveTaskId(forked.id);
              showToast("Branched into new task");
            }}
            onApproval={async (msgId, approve) => {
              if (!activeTaskId) return;
              await api.resolveApproval(activeTaskId, msgId, approve);
              await loadTaskDetail(activeTaskId);
              showToast(approve ? "Command approved" : "Command cancelled");
            }}
            onCopy={(txt) => {
              navigator.clipboard?.writeText(txt);
              showToast("Copied to clipboard");
            }}
          />

          {activeTask && activeTask.total_cost_usd >= softCap && !dismissedCaps[activeTask.id] && mode !== "local" && (
            <div className="max-w-2xl mx-auto w-full px-4 sm:px-6 pb-2">
              <div className="px-3.5 py-2 rounded-xl border border-[var(--warning)]/40 bg-[var(--warning)]/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[var(--warning)] font-medium">
                  Task spend (${activeTask.total_cost_usd.toFixed(3)}) reached your ${softCap.toFixed(2)} alert
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setMode("local");
                      showToast("Switched to M4 Local ($0)");
                    }}
                    className="px-2.5 py-1 rounded-md bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold"
                  >
                    Switch to M4 Local ($0)
                  </button>
                  <button
                    onClick={() => setDismissedCaps((prev) => ({ ...prev, [activeTask.id]: true }))}
                    className="px-2 py-1 rounded-md border border-[var(--border)] bg-[var(--card)]"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          )}

          <Composer
            mode={mode}
            agentId={agentId}
            agents={agents}
            sending={sending}
            onModeChange={setMode}
            onAgentChange={setAgentId}
            onSend={handleSend}
            onStop={() => abortRef.current?.abort()}
            onUpload={async (file) => {
              if (!activeTaskId) return null;
              const res = await api.uploadFile(activeTaskId, file);
              showToast(`Attached ${res.filename}`);
              return { filename: res.filename, kind: res.kind, media_url: res.media_url };
            }}
          />
        </main>

        <CanvasPane
          open={canvasOpen}
          taskId={activeTaskId}
          canvasJson={activeTask?.canvas_json || '{"type":"none"}'}
          onClose={() => setCanvasOpen(false)}
          onToast={showToast}
        />
      </div>

      <XrayDrawer
        open={xrayOpen}
        initialTab={xrayTab}
        tokens={tokens}
        memories={xrayMemories}
        summary={summary}
        onClose={() => setXrayOpen(false)}
        onDeleteMemory={async (id) => {
          await api.deleteMemory(id);
          if (activeTaskId) await loadTaskDetail(activeTaskId);
          await refreshStatus();
          showToast("Memory removed");
        }}
        onCompactNow={async () => {
          if (!activeTaskId) return;
          await api.compactTask(activeTaskId);
          await loadTaskDetail(activeTaskId);
          showToast("Compacted context on M4 Mini ($0.00)");
        }}
        onSaveSummary={async (txt) => {
          if (!activeTaskId) return;
          await api.updateSummary(activeTaskId, txt);
        }}
        onToast={showToast}
        onRefresh={() => {
          if (activeTaskId) loadTaskDetail(activeTaskId);
          refreshStatus();
        }}
      />

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        isAdmin={authState.role === "admin"}
        status={status}
        onClose={() => setSettingsOpen(false)}
        onToast={showToast}
        onRefreshStatus={refreshStatus}
        onCapChanged={setSoftCap}
        onAgentsChanged={() => api.listAgents().then(setAgents).catch(() => {})}
        onLogout={async () => {
          await api.logout();
          setSettingsOpen(false);
          setAuthState({ checked: true, needsSetup: false, authenticated: false, role: "user" });
        }}
      />

      <ProjectMemoryModal
        project={memoryProject}
        onClose={() => setMemoryProject(null)}
        onUpdated={(updated) => {
          setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          setMemoryProject(updated);
          if (activeTaskId) loadTaskDetail(activeTaskId);
        }}
        onToast={showToast}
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

      <div className="fixed bottom-4 right-4 z-50 space-y-2 pointer-events-none">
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
