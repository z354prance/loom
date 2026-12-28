import { useState } from "react";
import type { Project, SystemStatus, Task } from "../types";

interface Props {
  open: boolean;
  tasks: Task[];
  projects: Project[];
  activeTaskId: string | null;
  status: SystemStatus | null;
  runningTaskIds?: string[];
  unreadTaskIds?: Record<string, boolean>;
  onSelectTask: (id: string) => void;
  onNewTask: (projectId?: string | null) => void;
  onRenameTask: (id: string, title: string) => void;
  onMoveTask: (id: string, projectId: string | null) => void;
  onArchiveTask: (id: string, archived: boolean) => void;
  onDeleteTask: (id: string) => void;
  onCreateProject: (name: string, repoUrl: string) => Promise<void>;
  onDeleteProject: (id: string) => void;
  onOpenProjectMemory: (project: Project) => void;
  onOpenKnowledge: (tab: "obsidian" | "hindsight") => void;
  onClose: () => void;
}

export function Sidebar({
  open,
  tasks,
  projects,
  activeTaskId,
  status,
  runningTaskIds = [],
  unreadTaskIds = {},
  onSelectTask,
  onNewTask,
  onRenameTask,
  onMoveTask,
  onArchiveTask,
  onDeleteTask,
  onCreateProject,
  onDeleteProject,
  onOpenProjectMemory,
  onOpenKnowledge,
  onClose
}: Props) {
  const [addingProj, setAddingProj] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [movingTaskId, setMovingTaskId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>({});
  const [editTitle, setEditTitle] = useState("");
  const [projName, setProjName] = useState("");
  const [repoUrl, setRepoUrl] = useState("");

  if (!open) return null;

  const q = filter.trim().toLowerCase();
  const matchesFilter = (t: Task) => !q || t.title.toLowerCase().includes(q);
  const activeTasks = tasks.filter((t) => !t.archived && matchesFilter(t));
  const quickTasks = activeTasks.filter((t) => !t.project_id);
  const archivedTasks = tasks.filter((t) => !!t.archived && matchesFilter(t));

  const hermesOnline = status?.hermes.online ?? false;
  const localOnline = status?.m4_mini.online ?? false;
  const localLatency = status?.m4_mini.latency_ms;

  async function submitProject(e: React.FormEvent) {
    e.preventDefault();
    if (!projName.trim()) return;
    await onCreateProject(projName.trim(), repoUrl.trim());
    setProjName("");
    setRepoUrl("");
    setAddingProj(false);
  }

  function renderTaskRow(task: Task, isArchived: boolean) {
    const active = task.id === activeTaskId;
    const isEditing = editingTaskId === task.id;
    const isMoving = movingTaskId === task.id;

    if (isMoving) {
      return (
        <div key={task.id} className="px-2 py-1 border border-amber-500/50 bg-[#080808]">
          <select
            autoFocus
            value={task.project_id || ""}
            onChange={(e) => {
              const val = e.target.value || null;
              setMovingTaskId(null);
              if (val !== (task.project_id || null)) {
                onMoveTask(task.id, val);
              }
            }}
            onBlur={() => setMovingTaskId(null)}
            className="w-full bg-[#080808] text-xs text-[#e5e5e5] focus:outline-none"
          >
            <option value="">sessions (standalone)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      );
    }

    if (isEditing) {
      return (
        <div key={task.id} className="px-2 py-1 border border-amber-500/50 bg-[#080808]">
          <input
            autoFocus
            type="text"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && editTitle.trim()) {
                onRenameTask(task.id, editTitle.trim());
                setEditingTaskId(null);
              } else if (e.key === "Escape") {
                setEditingTaskId(null);
              }
            }}
            onBlur={() => {
              if (editTitle.trim() && editTitle.trim() !== task.title) {
                onRenameTask(task.id, editTitle.trim());
              }
              setEditingTaskId(null);
            }}
            className="w-full bg-transparent text-xs text-[#e5e5e5] focus:outline-none"
          />
        </div>
      );
    }

    return (
      <div
        key={task.id}
        onClick={() => onSelectTask(task.id)}
        className={`group relative w-full text-left px-2 py-1 text-xs flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
          active
            ? "text-amber-300 bg-amber-500/[0.08] border-l-2 border-amber-500"
            : "text-[#888888] hover:text-[#e5e5e5] hover:bg-white/[0.03] border-l-2 border-transparent"
        }`}
      >
        <span className={`truncate min-w-0 flex items-center gap-1.5 ${isArchived ? "opacity-60" : ""}`}>
          {runningTaskIds.includes(task.id) ? (
            <span className="text-amber-400 animate-pulse shrink-0" title="Running">●</span>
          ) : unreadTaskIds[task.id] ? (
            <span className="text-[#34d399] shrink-0" title="Finished">●</span>
          ) : null}
          <span className="truncate">{task.title}</span>
        </span>

        <div className="flex items-center gap-1 shrink-0 text-[10px]">
          {confirmDeleteId === task.id ? (
            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <span className="text-[#f87171]">del?</span>
              <button
                onClick={() => {
                  setConfirmDeleteId(null);
                  onDeleteTask(task.id);
                }}
                title="Confirm delete"
                className="text-[#f87171] hover:underline"
              >
                [y]
              </button>
              <button
                onClick={() => setConfirmDeleteId(null)}
                title="Cancel"
                className="text-[#737373] hover:text-white"
              >
                [n]
              </button>
            </div>
          ) : (
            <>
              {task.total_cost_usd > 0 && (
                <span className="group-hover:hidden tabular-nums text-[#666666]">
                  ${task.total_cost_usd.toFixed(3)}
                </span>
              )}
              <div className="hidden group-hover:flex items-center gap-1">
                {!isArchived && (projects.length > 0 || task.project_id) && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setMovingTaskId(task.id);
                    }}
                    title="Move to project"
                    className="text-[#737373] hover:text-amber-400"
                  >
                    mv
                  </button>
                )}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingTaskId(task.id);
                    setEditTitle(task.title);
                  }}
                  title="Rename"
                  className="text-[#737373] hover:text-white"
                >
                  rn
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onArchiveTask(task.id, !isArchived);
                  }}
                  title={isArchived ? "Restore" : "Archive"}
                  className="text-[#737373] hover:text-white"
                >
                  {isArchived ? "rs" : "ar"}
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDeleteId(task.id);
                  }}
                  title="Delete"
                  className="text-[#737373] hover:text-[#f87171]"
                >
                  ×
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      <div
        className="md:hidden fixed inset-0 bg-black/60 z-10"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="w-56 shrink-0 border-r border-[#1f1f1f] bg-[#050505] flex flex-col min-h-0 z-20 md:relative absolute inset-y-0 left-0 text-xs">
        <div className="p-3 space-y-2 border-b border-[#141414]">
          <div className="flex items-center justify-between">
            <span className="font-bold tracking-wider text-amber-500">HERMES</span>
            <button
              onClick={() => {
                onNewTask(null);
                if (window.innerWidth < 768) onClose();
              }}
              className="text-[#a3a3a3] hover:text-amber-400 transition-colors"
            >
              [+new]
            </button>
          </div>
        {tasks.length > 4 && (
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="/ filter sessions..."
            className="w-full px-2 py-1 border border-[#1f1f1f] bg-[#000000] text-[11px] text-[#e5e5e5] placeholder-[#525252] focus:outline-none focus:border-amber-500/50"
          />
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-3 space-y-5">
        {/* Projects Section */}
        <div className="space-y-1">
          <div className="px-2 flex items-center justify-between text-[11px] uppercase tracking-wider text-[#666666]">
            <span>projects</span>
            <button
              onClick={() => setAddingProj(!addingProj)}
              className="hover:text-amber-400 transition-colors"
            >
              {addingProj ? "[×]" : "[+]"}
            </button>
          </div>

          {addingProj && (
            <form onSubmit={submitProject} className="mx-1 mb-2 p-2 border border-[#1f1f1f] bg-[#080808] space-y-1.5 text-[11px]">
              <input
                autoFocus
                type="text"
                placeholder="project-name"
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
                className="w-full px-2 py-1 border border-[#1f1f1f] bg-[#000000] text-[#e5e5e5] placeholder-[#525252] focus:outline-none focus:border-amber-500/50"
              />
              <input
                type="text"
                placeholder="git url (optional)"
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                className="w-full px-2 py-1 border border-[#1f1f1f] bg-[#000000] text-[#e5e5e5] placeholder-[#525252] focus:outline-none focus:border-amber-500/50"
              />
              <button
                type="submit"
                className="w-full py-1 border border-amber-500/50 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
              >
                [create]
              </button>
            </form>
          )}

          <div className="space-y-1">
            {projects.map((p) => {
              const projTasks = activeTasks.filter((t) => t.project_id === p.id);
              const isCollapsed = !!collapsedProjects[p.id];
              const hasMem = !!(p.shared_memory && p.shared_memory.trim());
              return (
                <div key={p.id}>
                  <div
                    onClick={() =>
                      setCollapsedProjects((prev) => ({ ...prev, [p.id]: !prev[p.id] }))
                    }
                    className="group px-2 py-1 flex items-center justify-between gap-1 cursor-pointer hover:bg-white/[0.03] transition-colors"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[10px] text-[#666666] w-2.5 shrink-0">
                        {isCollapsed ? "▸" : "▾"}
                      </span>
                      <span className="truncate text-[#d4d4d4]">{p.name}</span>
                      {hasMem && (
                        <span
                          title="Has shared project memory"
                          className="text-[9px] text-amber-400/80 shrink-0"
                        >
                          ●
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-1 shrink-0 text-[10px]">
                      <span className="group-hover:hidden text-[#525252] tabular-nums">
                        {projTasks.length}
                      </span>
                      <div className="hidden group-hover:flex items-center gap-1">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenProjectMemory(p);
                          }}
                          title="Shared project memory"
                          className="text-[#737373] hover:text-amber-400"
                        >
                          mem
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setCollapsedProjects((prev) => ({ ...prev, [p.id]: false }));
                            onNewTask(p.id);
                          }}
                          title="New chat in project"
                          className="text-[#737373] hover:text-white"
                        >
                          +
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteProject(p.id);
                          }}
                          title="Delete project"
                          className="text-[#737373] hover:text-[#f87171]"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  </div>
                  {!isCollapsed && (
                    <div className="ml-3 pl-1.5 border-l border-[#1f1f1f] space-y-0.5 mt-0.5">
                      {projTasks.map((t) => renderTaskRow(t, false))}
                      {projTasks.length === 0 && (
                        <button
                          onClick={() => onNewTask(p.id)}
                          className="w-full text-left px-2 py-0.5 text-[11px] text-[#525252] hover:text-amber-400"
                        >
                          + new session
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Standalone Sessions Section */}
        <div className="space-y-1">
          <div className="px-2 text-[11px] uppercase tracking-wider text-[#666666]">sessions</div>
          <div className="space-y-0.5">
            {quickTasks.map((task) => renderTaskRow(task, false))}
            {quickTasks.length === 0 && (
              <div className="px-2 py-0.5 text-[11px] text-[#525252]">empty</div>
            )}
          </div>
        </div>

        {archivedTasks.length > 0 && (
          <div className="space-y-1">
            <button
              onClick={() => setShowArchived((v) => !v)}
              className="w-full px-2 flex items-center justify-between text-[11px] uppercase tracking-wider text-[#666666] hover:text-[#d4d4d4]"
            >
              <span>archived ({archivedTasks.length})</span>
              <span>{showArchived ? "−" : "+"}</span>
            </button>
            {showArchived && (
              <div className="space-y-0.5">
                {archivedTasks.map((task) => renderTaskRow(task, true))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Live Service Rail */}
      <div className="p-3 border-t border-[#1f1f1f] space-y-1 text-[11px] text-[#737373]">
        <button
          type="button"
          onClick={() => onOpenKnowledge("hindsight")}
          className="w-full flex items-center justify-between hover:text-[#e5e5e5] transition-colors text-left"
        >
          <span>hindsight</span>
          <span className={status?.hindsight ? (status.hindsight.online ? "text-[#34d399]" : "text-amber-400") : "text-[#34d399]"}>
            ● {status?.hindsight ? (status.hindsight.online ? "ok" : "off") : "ok"}
          </span>
        </button>
        <button
          type="button"
          onClick={() => onOpenKnowledge("obsidian")}
          className="w-full flex items-center justify-between hover:text-[#e5e5e5] transition-colors text-left"
        >
          <span>obsidian</span>
          <span className={status?.obsidian?.exists === false ? "text-amber-400" : "text-[#34d399]"}>
            ● {status?.obsidian?.exists ? `${status.obsidian.note_count} notes` : "/vault"}
          </span>
        </button>
        <div className="flex items-center justify-between">
          <span>hermes</span>
          <span className={hermesOnline ? "text-[#34d399]" : "text-amber-400"}>
            ● {hermesOnline ? `${status?.hermes.latency_ms ?? 0}ms` : "off"}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>omlx</span>
          <span className={localOnline ? "text-[#34d399]" : "text-[#525252]"}>
            ● {localOnline ? `${localLatency ?? 0}ms` : "off"}
          </span>
        </div>
      </div>
    </aside>
    </>
  );
}
