import type { SystemStatus, Task } from "../types";
import { LoomLogo } from "./Logo";

interface Props {
  status: SystemStatus | null;
  activeTask: Task | null;
  onToggleSidebar: () => void;
  onToggleCanvas: () => void;
  onOpenAnalytics: () => void;
  onOpenSettings: () => void;
  onOpenCmd: () => void;
}

export function TopHud({
  status,
  activeTask,
  onToggleSidebar,
  onToggleCanvas,
  onOpenAnalytics,
  onOpenSettings,
  onOpenCmd
}: Props) {
  const remaining = status?.credits.remaining_usd;
  const balStr = remaining !== null && remaining !== undefined ? `$${remaining.toFixed(2)}` : "--";
  const todayStr = status ? `-$${status.today_spend_usd.toFixed(2)} today` : "$0.00 today";
  const taskCost = activeTask ? `$${activeTask.total_cost_usd.toFixed(3)}` : "$0.000";

  const hermesOnline = status?.hermes.online ?? false;
  const hermesModel = status?.hermes.default_model?.split("/").pop() || "hermes-agent";
  const m4Online = status?.m4_mini.online ?? false;

  return (
    <header className="shrink-0 h-12 px-3 border-b border-[var(--border)] bg-[var(--sidebar)]/95 flex items-center justify-between gap-2 z-20">
      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={onToggleSidebar}
          title="Toggle Sidebar"
          className="p-1.5 rounded-lg hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md bg-[var(--primary)]/12 border border-[var(--primary)]/35 flex items-center justify-center">
            <LoomLogo size={14} />
          </div>
          <span className="font-mono font-semibold text-xs tracking-[0.18em] text-[var(--foreground)] hidden sm:inline">
            LOOM
          </span>
        </div>
        <button
          onClick={onOpenCmd}
          className="hidden md:flex items-center gap-2 ml-1.5 px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)]/40 text-[11px] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
        >
          <span>Search</span>
          <span className="font-mono text-[10px] px-1 rounded bg-[var(--secondary)] text-[var(--muted-foreground)]">Ctrl+K</span>
        </button>
      </div>

      {/* 4-Cell Precision Cockpit Telemetry HUD */}
      <div className="hidden lg:flex items-stretch rounded-lg border border-[var(--border)] bg-[var(--background)] overflow-hidden text-[11px] divide-x divide-[var(--border)]">
        <button
          onClick={onOpenAnalytics}
          title="Open Spend & Cache Savings Dashboard"
          className="px-3 py-1 flex flex-col justify-center min-w-[132px] hover:bg-[var(--secondary)]/70 transition-colors text-left"
        >
          <div className="flex items-center justify-between gap-2 w-full text-[10px] font-mono uppercase tracking-wider text-[var(--muted-foreground)]">
            <span>Credits</span>
            <span className="text-[var(--primary)]">{todayStr}</span>
          </div>
          <div className="flex items-center gap-2 w-full mt-0.5">
            <span className="font-mono font-semibold tabular-nums text-[var(--foreground)]">{balStr}</span>
            <div className="flex-1 h-1 rounded-full bg-[var(--secondary)] overflow-hidden">
              <div
                className="h-full bg-[var(--primary)] rounded-full"
                style={{ width: remaining ? `${Math.min(100, (remaining / 25) * 100)}%` : "0%" }}
              />
            </div>
          </div>
        </button>

        <div className="px-3 py-1 flex flex-col justify-center min-w-[125px]">
          <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider text-[var(--muted-foreground)]">
            <span>Task</span>
            <span className="text-[var(--primary)] truncate max-w-[80px] normal-case">
              {activeTask?.route_label.split("·")[1]?.trim() || "live"}
            </span>
          </div>
          <div className="flex items-center gap-1.5 mt-0.5 font-mono tabular-nums">
            <span className="font-semibold text-[var(--foreground)]">{taskCost}</span>
            <span className="text-[var(--muted-foreground)] truncate max-w-[82px]">
              {activeTask?.route_label.split("→")[1]?.split("·")[0]?.trim() || "Ready"}
            </span>
          </div>
        </div>

        <button
          onClick={onOpenSettings}
          title="Configure Hermes Agent URL & API Key"
          className="px-3 py-1 flex flex-col justify-center min-w-[138px] hover:bg-[var(--secondary)]/70 transition-colors text-left"
        >
          <div className="flex items-center justify-between gap-2 w-full text-[10px] font-mono uppercase tracking-wider text-[var(--muted-foreground)]">
            <span className="flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full ${hermesOnline ? "bg-[var(--success)]" : "bg-[var(--warning)]"}`} />
              Hermes
            </span>
            <span className={hermesOnline ? "text-[var(--success)] normal-case" : "text-[var(--warning)] normal-case"}>
              {hermesOnline ? `${status?.hermes.latency_ms ?? 0}ms` : "offline"}
            </span>
          </div>
          <div className="font-mono text-[var(--foreground)] mt-0.5 truncate max-w-[126px]">
            {hermesModel}
          </div>
        </button>

        <div className="px-3 py-1 flex flex-col justify-center min-w-[128px]">
          <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider text-[var(--muted-foreground)]">
            <span className="flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full ${m4Online ? "bg-[var(--success)]" : "bg-[var(--warning)]"}`} />
              M4 Mini
            </span>
            <span className={m4Online ? "text-[var(--success)] normal-case" : "text-[var(--warning)] normal-case"}>
              {m4Online ? `${status?.m4_mini.latency_ms ?? 0}ms` : "offline"}
            </span>
          </div>
          <div className="font-mono text-[var(--foreground)] mt-0.5 truncate max-w-[120px]">
            {status?.m4_mini.model || "qwen3.5:9b"}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          onClick={onToggleCanvas}
          className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)]/45 hover:text-[var(--foreground)] text-[var(--muted-foreground)] text-xs font-mono flex items-center gap-1.5 transition-colors"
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
