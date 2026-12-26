import type { SystemStatus, Task } from "../types";
import { LoomLogo } from "./Logo";

interface Props {
  status: SystemStatus | null;
  activeTask: Task | null;
  canvasOpen: boolean;
  canExport: boolean;
  onToggleSidebar: () => void;
  onToggleCanvas: () => void;
  onOpenPreview: () => void;
  onExport: () => void;
  onOpenAnalytics: () => void;
  onOpenSettings: () => void;
  onOpenCmd: () => void;
}

export function TopHud({
  status,
  activeTask,
  canvasOpen,
  canExport,
  onToggleSidebar,
  onToggleCanvas,
  onOpenPreview,
  onExport,
  onOpenAnalytics,
  onOpenSettings,
  onOpenCmd
}: Props) {
  const remaining = status?.credits.remaining_usd;
  const balStr = remaining !== null && remaining !== undefined ? `$${remaining.toFixed(2)}` : "--";
  const todayStr = status ? `-$${status.today_spend_usd.toFixed(2)}` : "$0.00";

  const hermesOnline = status?.hermes.online ?? false;
  const hermesModel = status?.hermes.default_model?.split("/").pop() || "hermes-agent";
  const hermesLatency = status?.hermes.latency_ms ?? 0;
  const m4Online = status?.m4_mini.online ?? false;
  const m4Model = status?.m4_mini.model || "local";
  const m4Latency = status?.m4_mini.latency_ms ?? 0;

  const statusTitle = [
    `Hermes: ${hermesOnline ? `${hermesModel} (${hermesLatency}ms)` : "offline"}`,
    `Local: ${m4Online ? `${m4Model} (${m4Latency}ms)` : "offline"}`
  ].join("\n");

  return (
    <header className="shrink-0 h-12 px-3 border-b border-[var(--border)] bg-[var(--sidebar)]/95 flex items-center justify-between gap-2 z-20">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button
          onClick={onToggleSidebar}
          title="Toggle Sidebar"
          className="p-1.5 rounded-lg hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors shrink-0"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>

        <div className="w-6 h-6 rounded-md bg-[var(--primary)]/12 border border-[var(--primary)]/35 flex items-center justify-center shrink-0">
          <LoomLogo size={14} />
        </div>

        <span className="h-4 w-px bg-[var(--border)] hidden sm:inline-block shrink-0" />

        <h1 className="text-xs font-semibold tracking-tight truncate text-[var(--foreground)] min-w-0">
          {activeTask?.title || "Loom"}
        </h1>

        {activeTask?.preview_url && (
          <button
            onClick={onOpenPreview}
            title="Open live preview"
            className="px-2 py-0.5 rounded-full border border-[var(--success)]/35 bg-[var(--success)]/10 text-[var(--success)] text-[10px] font-mono uppercase tracking-wider shrink-0 flex items-center gap-1 hover:bg-[var(--success)]/15 transition-colors"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--success)]" />
            Live
          </button>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          onClick={onOpenAnalytics}
          title="Open Spend & Cache Savings Dashboard"
          className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)]/45 text-[11px] font-mono tabular-nums transition-colors"
        >
          <span className="font-semibold text-[var(--foreground)]">{balStr}</span>
          <span className="text-[var(--primary)]/85">{todayStr}</span>
        </button>

        <button
          onClick={onOpenSettings}
          title={statusTitle}
          className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)]/45 text-[11px] font-mono transition-colors"
        >
          <span className="flex items-center gap-1.5 text-[var(--foreground)]">
            <span className={`w-1.5 h-1.5 rounded-full ${hermesOnline ? "bg-[var(--success)]" : "bg-[var(--warning)]"}`} />
            <span>Hermes</span>
            {hermesOnline && (
              <span className="text-[var(--muted-foreground)] hidden lg:inline">{hermesLatency}ms</span>
            )}
          </span>
          <span className="h-3 w-px bg-[var(--border)]" />
          <span
            className={`w-1.5 h-1.5 rounded-full ${m4Online ? "bg-[var(--success)]" : "bg-[var(--muted-foreground)]/40"}`}
            title={`Local: ${m4Online ? `${m4Model} (${m4Latency}ms)` : "offline"}`}
          />
        </button>

        {canExport && (
          <button
            onClick={onExport}
            title="Export chat as Markdown"
            className="hidden sm:inline-flex items-center px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)]/45 text-[11px] font-mono text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
          >
            Export .md
          </button>
        )}

        <button
          onClick={onOpenCmd}
          title="Command Palette (Ctrl+K)"
          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)]/45 text-[11px] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24">
            <circle cx="11" cy="11" r="7" />
            <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
          </svg>
          <span className="font-mono text-[10px] hidden lg:inline">⌘K</span>
        </button>

        <button
          onClick={onToggleCanvas}
          title="Toggle Preview Pane"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono transition-colors ${
            canvasOpen
              ? "border-[var(--primary)]/60 bg-[var(--primary)]/12 text-[var(--primary)]"
              : "border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)]/45 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          }`}
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <path d="M15 3v18" />
          </svg>
          <span className="hidden sm:inline">Preview</span>
        </button>

        <button
          onClick={onOpenSettings}
          title="Settings"
          className="p-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)]/45 text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        </button>
      </div>
    </header>
  );
}
