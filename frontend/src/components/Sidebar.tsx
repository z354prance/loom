import { useState } from "react";
import type { Project, Task } from "../types";

interface Props {
  open: boolean;
  tasks: Task[];
  projects: Project[];
  activeTaskId: string | null;
  hindsightUrl: string;
  obsidianUrl: string;
  onSelectTask: (id: string) => void;
  onNewTask: (projectId?: string | null) => void;
  onRenameTask: (id: string, title: string) => void;
  onMoveTask: (id: string, projectId: string | null) => void;
  onArchiveTask: (id: string, archived: boolean) => void;
  onDeleteTask: (id: string) => void;
  onCreateProject: (name: string, repoUrl: string) => Promise<void>;
  onDeleteProject: (id: string) => void;
}

export function Sidebar({
  open,
  tasks,
  projects,
  activeTaskId,
  hindsightUrl,
  obsidianUrl,
  onSelectTask,
  onNewTask,
  onRenameTask,
  onMoveTask,
  onArchiveTask,
  onDeleteTask,
  onCreateProject,
  onDeleteProject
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
        <div key={task.id} className="px-2 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--primary)]">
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
            className="w-full bg-[var(--card)] text-xs text-[var(--foreground)] focus:outline-none"
          >
            <option value="">Quick Tasks (Standalone)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                Project: {p.name}
              </option>
            ))}
          </select>
        </div>
      );
    }

    if (isEditing) {
      return (
        <div key={task.id} className="px-2 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--primary)]">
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
            className="w-full bg-transparent text-xs focus:outline-none"
          />
        </div>
      );
    }

    return (
      <div
        key={task.id}
        onClick={() => onSelectTask(task.id)}
        className={`group relative w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors flex items-center justify-between gap-1.5 cursor-pointer ${
          active ? "bg-[var(--card)] border border-[var(--border)] font-medium" : "hover:bg-[var(--card)]/50 text-[var(--muted-foreground)]"
        }`}
      >
        {active && <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-[var(--primary)]" />}
        <span className="flex items-center gap-2 min-w-0">
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${task.preview_url ? "bg-[var(--success)]" : active ? "bg-[var(--primary)]" : "bg-[var(--muted-foreground)]/40"}`} />
          <span className={`truncate ${active ? "text-[var(--foreground)]" : "text-[var(--secondary-foreground)]/85"} ${isArchived ? "opacity-60" : ""}`}>{task.title}</span>
        </span>

        <div className="flex items-center gap-1 shrink-0">
          {confirmDeleteId === task.id ? (
            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <span className="text-[10px] font-mono text-[var(--error)]">Delete?</span>
              <button
                onClick={() => {
                  setConfirmDeleteId(null);
                  onDeleteTask(task.id);
                }}
                title="Confirm delete"
                className="px-1.5 py-0.5 rounded bg-[var(--error)]/20 border border-[var(--error)]/40 text-[var(--error)] hover:bg-[var(--error)]/30 text-[10px] font-mono"
              >
                ✓
              </button>
              <button
                onClick={() => setConfirmDeleteId(null)}
                title="Cancel"
                className="px-1.5 py-0.5 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] text-[10px] font-mono"
              >
                ×
              </button>
            </div>
          ) : (
            <>
              {task.total_cost_usd > 0 && (
                <span className="group-hover:hidden font-mono text-[11px] tabular-nums text-[var(--primary)]">
                  ${task.total_cost_usd.toFixed(3)}
                </span>
              )}
              <div className="hidden group-hover:flex items-center gap-0.5">
                {!isArchived && (projects.length > 0 || task.project_id) && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setMovingTaskId(task.id);
                    }}
                    title="Move to project"
                    className="p-1 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
                    </svg>
                  </button>
                )}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingTaskId(task.id);
                    setEditTitle(task.title);
                  }}
                  title="Rename task"
                  className="p-1 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onArchiveTask(task.id, !isArchived);
                  }}
                  title={isArchived ? "Restore task" : "Archive task"}
                  className="p-1 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                >
                  {isArchived ? (
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
                    </svg>
                  ) : (
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4" />
                    </svg>
                  )}
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDeleteId(task.id);
                  }}
                  title="Delete task"
                  className="p-1 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--error)]"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <aside className="w-60 shrink-0 border-r border-[var(--border)] bg-[var(--sidebar)] flex flex-col min-h-0 z-20 md:relative absolute inset-y-0 left-0">
      <div className="p-2.5 space-y-2">
        <button
          onClick={() => onNewTask(null)}
          className="w-full py-1.5 px-3 rounded-lg border border-[var(--primary)]/45 bg-[var(--primary)]/10 text-[var(--primary)] hover:bg-[var(--primary)]/20 font-mono text-[11px] uppercase tracking-wider font-semibold flex items-center justify-center gap-1.5 transition-colors"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
          New Task
        </button>
        {tasks.length > 4 && (
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter chats..."
            className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs text-[var(--foreground)] placeholder-[var(--placeholder)] focus:outline-none focus:border-[var(--primary)]/50"
          />
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-5">
        <div>
          <div className="px-2 pb-1 text-[10px] font-mono uppercase tracking-widest text-[var(--muted-foreground)]">Chats</div>
          <div className="space-y-0.5">
            {quickTasks.map((task) => renderTaskRow(task, false))}
            {quickTasks.length === 0 && (
              <div className="px-2 py-1 text-xs text-[var(--muted-foreground)]">No standalone chats</div>
            )}
          </div>
        </div>

        {archivedTasks.length > 0 && (
          <div>
            <button
              onClick={() => setShowArchived((v) => !v)}
              className="w-full px-2 pb-1 flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              <span>Archived ({archivedTasks.length})</span>
              <span className="font-mono">{showArchived ? "−" : "+"}</span>
            </button>
            {showArchived && (
              <div className="space-y-0.5">
                {archivedTasks.map((task) => renderTaskRow(task, true))}
              </div>
            )}
          </div>
        )}

        <div>
          <div className="px-2 pb-1 flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-[var(--muted-foreground)]">
            <span>Projects</span>
            <button onClick={() => setAddingProj(!addingProj)} className="hover:text-[var(--foreground)] font-mono">
              {addingProj ? "×" : "+"}
            </button>
          </div>

          {addingProj && (
            <form onSubmit={submitProject} className="mb-2 p-2 rounded-lg border border-[var(--border)] bg-[var(--card)] space-y-1.5 text-xs">
              <input
                type="text"
                placeholder="Project name"
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
                className="w-full px-2 py-1 rounded border border-[var(--border)] bg-[var(--background)] focus:outline-none focus:border-[var(--primary)]"
              />
              <input
                type="text"
                placeholder="Git URL (optional)"
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                className="w-full px-2 py-1 rounded border border-[var(--border)] bg-[var(--background)] focus:outline-none focus:border-[var(--primary)]"
              />
              <button type="submit" className="w-full py-1 rounded bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold">
                Create Project
              </button>
            </form>
          )}

          <div className="space-y-1.5 text-xs">
            {projects.map((p) => {
              const projTasks = activeTasks.filter((t) => t.project_id === p.id);
              const isCollapsed = !!collapsedProjects[p.id];
              return (
                <div key={p.id}>
                  <div
                    onClick={() =>
                      setCollapsedProjects((prev) => ({ ...prev, [p.id]: !prev[p.id] }))
                    }
                    className="group w-full px-2 py-1.5 rounded-lg hover:bg-[var(--card)]/60 flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[10px] text-[var(--muted-foreground)] w-3 text-center shrink-0">
                        {isCollapsed ? "▸" : "▾"}
                      </span>
                      <span className="truncate font-medium text-[var(--foreground)]">{p.name}</span>
                    </span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <span className="group-hover:hidden px-1.5 py-0.5 rounded bg-[var(--secondary)] font-mono text-xs text-[var(--muted-foreground)]">
                        {projTasks.length}
                      </span>
                      <div className="hidden group-hover:flex items-center gap-0.5">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setCollapsedProjects((prev) => ({ ...prev, [p.id]: false }));
                            onNewTask(p.id);
                          }}
                          title="New chat in this project"
                          className="p-1 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] font-mono"
                        >
                          +
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteProject(p.id);
                          }}
                          title="Delete project"
                          className="p-1 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--error)]"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  </div>
                  {!isCollapsed && (
                    <div className="pl-2.5 ml-1.5 border-l border-[var(--border)] space-y-0.5 mt-0.5">
                      {projTasks.map((t) => renderTaskRow(t, false))}
                      {projTasks.length === 0 && (
                        <button
                          onClick={() => onNewTask(p.id)}
                          className="w-full text-left px-2 py-1 rounded text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                        >
                          + Start first chat
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="p-2.5 border-t border-[var(--border)] grid grid-cols-2 gap-1.5">
        <a
          href={hindsightUrl || "http://10.0.0.92:9999"}
          target="_blank"
          rel="noreferrer"
          className="px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)]/45 hover:text-[var(--foreground)] text-[var(--muted-foreground)] flex items-center justify-center gap-1 font-mono text-[11px] transition-colors"
        >
          <span>Hindsight</span>
          <span className="text-[var(--primary)] text-[10px]">↗</span>
        </a>
        <a
          href={obsidianUrl || "http://10.0.0.91:3000"}
          target="_blank"
          rel="noreferrer"
          className="px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)]/45 hover:text-[var(--foreground)] text-[var(--muted-foreground)] flex items-center justify-center gap-1 font-mono text-[11px] transition-colors"
        >
          <span>Obsidian</span>
          <span className="text-[var(--primary)] text-[10px]">↗</span>
        </a>
      </div>
    </aside>
  );
}
