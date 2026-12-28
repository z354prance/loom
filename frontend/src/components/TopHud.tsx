import type { Project, Task } from "../types";

interface Props {
  activeTask: Task | null;
  activeProject: Project | null;
  canvasOpen: boolean;
  canExport: boolean;
  artifactCount?: number;
  runningCount?: number;
  notifyEnabled?: boolean;
  onToggleNotify?: () => void;
  onToggleSidebar: () => void;
  onToggleCanvas: () => void;
  onOpenPreview: () => void;
  onOpenArtifacts?: () => void;
  onOpenProjectMemory: (project: Project) => void;
  onExport: () => void;
  onOpenSettings: () => void;
  onOpenCmd: () => void;
}

export function TopHud({
  activeTask,
  activeProject,
  canvasOpen,
  canExport,
  artifactCount = 0,
  runningCount = 0,
  notifyEnabled = false,
  onToggleNotify,
  onToggleSidebar,
  onToggleCanvas,
  onOpenPreview,
  onOpenArtifacts,
  onOpenProjectMemory,
  onExport,
  onOpenSettings,
  onOpenCmd
}: Props) {
  return (
    <header className="shrink-0 min-h-9 pb-1.5 px-3 border-b border-[#1f1f1f] bg-[#050505] flex items-center justify-between gap-2 z-20 text-xs safe-top">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button
          onClick={onToggleSidebar}
          title="Toggle Sidebar"
          aria-label="Toggle sidebar"
          className="text-[#9ca3af] hover:text-amber-400 transition-colors shrink-0 px-1"
        >
          [≡]
        </button>

        <div className="flex items-center gap-1.5 min-w-0 truncate">
          {activeProject && (
            <>
              <span className="text-amber-400 font-semibold truncate">{activeProject.name}</span>
              <span className="text-[#525252] shrink-0">/</span>
            </>
          )}
          <span className="text-[#e5e5e5] truncate">{activeTask?.title || "new-session"}</span>
        </div>

        {activeProject && (
          <button
            onClick={() => onOpenProjectMemory(activeProject)}
            title="Edit shared project memory"
            aria-label="Edit shared project memory"
            className="text-xs text-[#9ca3af] hover:text-amber-400 transition-colors shrink-0"
          >
            [mem]
          </button>
        )}

        {activeTask?.preview_url && (
          <button
            onClick={onOpenPreview}
            title="Open live preview"
            className="text-[11px] text-[#34d399] hover:underline shrink-0 flex items-center gap-1"
          >
            <span>●</span>
            <span>live</span>
          </button>
        )}
      </div>

      <div className="flex items-center gap-2.5 shrink-0 text-xs">
        {canExport && (
          <button
            onClick={onExport}
            title="Export chat as Markdown"
            aria-label="Export chat as Markdown"
            className="hidden sm:inline text-[#9ca3af] hover:text-[#e5e5e5] transition-colors"
          >
            [export]
          </button>
        )}
        {runningCount > 0 && (
          <span
            className="text-amber-400 flex items-center gap-1 shrink-0 tabular-nums"
            title={`${runningCount} task(s) running`}
            aria-live="polite"
          >
            <span className="animate-pulse" aria-hidden="true">●</span>
            <span>{runningCount} running</span>
          </span>
        )}
        {onToggleNotify && (
          <button
            onClick={onToggleNotify}
            title="Toggle browser completion notifications"
            aria-label={notifyEnabled ? "Disable browser completion notifications" : "Enable browser completion notifications"}
            className={`hidden sm:inline transition-colors ${
              notifyEnabled ? "text-[#34d399]" : "text-[#9ca3af] hover:text-[#e5e5e5]"
            }`}
          >
            [notify: {notifyEnabled ? "on" : "off"}]
          </button>
        )}
        {artifactCount > 0 && onOpenArtifacts && (
          <button
            onClick={onOpenArtifacts}
            title="View session artifacts"
            aria-label={`View ${artifactCount} session artifacts`}
            className="text-amber-300 hover:text-amber-200 transition-colors"
          >
            [artifacts ({artifactCount})]
          </button>
        )}
        <button
          onClick={onToggleCanvas}
          title="Toggle Preview Pane"
          aria-label="Toggle preview pane"
          className={`transition-colors ${
            canvasOpen ? "text-amber-400" : "text-[#9ca3af] hover:text-[#e5e5e5]"
          }`}
        >
          [preview]
        </button>
        <button
          onClick={onOpenCmd}
          title="Command Palette (Ctrl+K)"
          aria-label="Open command palette"
          className="hidden sm:inline text-[#9ca3af] hover:text-[#e5e5e5] transition-colors"
        >
          [⌘K]
        </button>
        <button
          onClick={onOpenSettings}
          title="Settings"
          aria-label="Open settings"
          className="text-[#9ca3af] hover:text-amber-400 transition-colors"
        >
          [config]
        </button>
      </div>
    </header>
  );
}
