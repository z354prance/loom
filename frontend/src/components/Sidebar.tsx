import { useState } from "react";
import type { Project, Task } from "../types";

interface Props {
  open: boolean;
  tasks: Task[];
  projects: Project[];
  activeTaskId: string | null;
  memoryCount: number;
  onSelectTask: (id: string) => void;
  onNewTask: (projectId?: string | null) => void;
  onCreateProject: (name: string, repoUrl: string) => Promise<void>;
  onOpenXray: () => void;
}

export function Sidebar({
  open,
  tasks,
  projects,
  activeTaskId,
  memoryCount,
  onSelectTask,
  onNewTask,
  onCreateProject,
  onOpenXray
}: Props) {
  const [addingProj, setAddingProj] = useState(false);
  const [projName, setProjName] = useState("");
  const [repoUrl, setRepoUrl] = useState("");

  if (!open) return null;

  async function submitProject(e: React.FormEvent) {
    e.preventDefault();
    if (!projName.trim()) return;
    await onCreateProject(projName.trim(), repoUrl.trim());
    setProjName("");
    setRepoUrl("");
    setAddingProj(false);
  }

  return (
    <aside className="w-60 shrink-0 border-r border-[var(--border)] bg-[var(--sidebar)] flex flex-col min-h-0 z-20 md:relative absolute inset-y-0 left-0">
      <div className="p-2.5">
        <button
          onClick={() => onNewTask(null)}
          className="w-full py-1.5 px-3 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
          New Task
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-5">
        <div>
          <div className="px-2 pb-1 text-xs font-medium text-[var(--muted-foreground)]">Quick Tasks</div>
          <div className="space-y-0.5">
            {tasks.map((task) => {
              const active = task.id === activeTaskId;
              return (
                <button
                  key={task.id}
                  onClick={() => onSelectTask(task.id)}
                  className={`relative w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors flex items-center justify-between gap-2 ${
                    active ? "bg-[var(--card)] border border-[var(--border)] font-medium" : "hover:bg-[var(--card)]/50 text-[var(--muted-foreground)]"
                  }`}
                >
                  {active && <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-[var(--primary)]" />}
                  <span className="flex items-center gap-2 min-w-0">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${task.total_cost_usd === 0 ? "bg-[var(--success)]" : "bg-[var(--primary)]"}`} />
                    <span className="truncate text-[var(--foreground)]">{task.title}</span>
                  </span>
                  <span className={`font-mono text-xs shrink-0 tabular-nums ${task.total_cost_usd === 0 ? "text-[var(--success)]" : "text-[var(--muted-foreground)]"}`}>
                    ${task.total_cost_usd.toFixed(3)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="px-2 pb-1 flex items-center justify-between text-xs font-medium text-[var(--muted-foreground)]">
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

          <div className="space-y-0.5 text-xs">
            {projects.map((p) => (
              <button
                key={p.id}
                onClick={() => onNewTask(p.id)}
                title="Start new task in this project"
                className="w-full px-2 py-1.5 rounded-lg hover:bg-[var(--card)]/60 flex items-center justify-between transition-colors text-left"
              >
                <span className="truncate text-[var(--foreground)]">{p.name}</span>
                <span className="px-1.5 py-0.5 rounded bg-[var(--secondary)] font-mono text-xs text-[var(--muted-foreground)]">{p.branch}</span>
              </button>
            ))}
            {projects.length === 0 && !addingProj && (
              <div className="px-2 py-1 text-xs text-[var(--muted-foreground)]">No projects yet</div>
            )}
          </div>
        </div>
      </div>

      <div className="p-2.5 border-t border-[var(--border)]">
        <button
          onClick={onOpenXray}
          className="w-full px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--secondary)] flex items-center justify-between text-xs transition-colors"
        >
          <span className="flex items-center gap-2 font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--chart-2)]" />
            Memory Bank
          </span>
          <span className="px-1.5 py-0.5 rounded bg-[var(--primary)]/15 text-[var(--primary)] font-mono text-xs font-medium">
            {memoryCount}
          </span>
        </button>
      </div>
    </aside>
  );
}
