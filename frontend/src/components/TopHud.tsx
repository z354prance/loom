import type { SystemStatus, Task, TokenBreakdown } from "../types";
import { LoomLogo } from "./Logo";

interface Props {
  status: SystemStatus | null;
  activeTask: Task | null;
  tokens: TokenBreakdown;
  onToggleSidebar: () => void;
  onToggleCanvas: () => void;
  onOpenXray: () => void;
  onOpenAnalytics: () => void;
  onOpenSettings: () => void;
  onOpenCmd: () => void;
}

export function TopHud({
  status,
  activeTask,
  tokens,
  onToggleSidebar,
  onToggleCanvas,
  onOpenXray,
  onOpenAnalytics,
  onOpenSettings,
  onOpenCmd
}: Props) {
  const remaining = status?.credits.remaining_usd;
  const balStr = remaining !== null && remaining !== undefined ? `$${remaining.toFixed(2)}` : "--";
  const todayStr = status ? `-$${status.today_spend_usd.toFixed(2)} today` : "$0.00 today";
  const taskCost = activeTask ? `$${activeTask.total_cost_usd.toFixed(3)}` : "$0.000";
  const totTok = tokens.system + tokens.memories + tokens.summary + tokens.recent;
  const tokStr = `${(totTok / 1000).toFixed(1)}k / 16k`;

  const pct = (v: number) => `${totTok > 0 ? Math.max(2, Math.round((v / totTok) * 100)) : 25}%`;
  const m4Online = status?.m4_mini.online ?? false;

  return (
    <header className="shrink-0 h-14 px-3 border-b border-[var(--border)] bg-[var(--card)]/90 flex items-center justify-between gap-2 z-20">
      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={onToggleSidebar}
          title="Toggle Sidebar"
          className="p-1.5 rounded-lg hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[var(--primary)]/15 border border-[var(--primary)]/30 flex items-center justify-center">
            <LoomLogo size={16} />
          </div>
          <span className="font-semibold text-sm tracking-tight hidden sm:inline">Loom</span>
        </div>
        <button
          onClick={onOpenCmd}
          className="hidden md:flex items-center gap-1.5 ml-1 px-2 py-1 rounded-md border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--secondary)] text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
        >
          <span>Search</span>
          <span className="font-mono text-xs opacity-75">Ctrl+K</span>
        </button>
      </div>

      {/* 4-Cell Precision Cockpit Telemetry Bar */}
      <div className="hidden lg:flex items-stretch rounded-xl border border-[var(--border)] bg-[var(--background)]/80 overflow-hidden text-xs divide-x divide-[var(--border)]">
        <button onClick={onOpenAnalytics} title="Open Spend & Cache Savings Dashboard" className="px-3 py-1 flex flex-col justify-center min-w-[125px] hover:bg-[var(--secondary)]/60 transition-colors text-left">
          <div className="flex items-center justify-between gap-2 w-full text-[var(--muted-foreground)]">
            <span className="font-medium tracking-wide">CREDITS</span>
            <span className="font-mono text-[var(--success)]">{todayStr}</span>
          </div>
          <div className="flex items-center gap-2 w-full mt-0.5">
            <span className="font-mono font-semibold tabular-nums">{balStr}</span>
            <div className="flex-1 h-1 rounded-full bg-[var(--secondary)] overflow-hidden">
              <div className="h-full bg-[var(--success)] rounded-full" style={{ width: remaining ? `${Math.min(100, (remaining / 25) * 100)}%` : "0%" }} />
            </div>
          </div>
        </button>

        <div className="px-3 py-1 flex flex-col justify-center min-w-[120px]">
          <div className="flex items-center justify-between gap-2 text-[var(--muted-foreground)]">
            <span className="font-medium tracking-wide">TASK</span>
            <span className="font-mono text-[var(--primary)] truncate max-w-[85px]">{activeTask?.route_label.split("·")[1]?.trim() || "Auto"}</span>
          </div>
          <div className="flex items-center gap-1.5 mt-0.5 font-mono tabular-nums">
            <span className="font-semibold">{taskCost}</span>
            <span className="text-[var(--muted-foreground)] truncate max-w-[85px]">{activeTask?.route_label.split("→")[1]?.split("·")[0]?.trim() || "Ready"}</span>
          </div>
        </div>

        <button onClick={onOpenXray} className="px-3 py-1 flex flex-col justify-center min-w-[150px] hover:bg-[var(--secondary)]/60 transition-colors text-left">
          <div className="flex items-center justify-between gap-2 w-full text-[var(--muted-foreground)]">
            <span className="font-medium tracking-wide">CONTEXT</span>
            <span className="font-mono text-[var(--foreground)]">{tokStr}</span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[var(--secondary)] overflow-hidden flex gap-px mt-1">
            <div className="bg-[var(--chart-1)]" style={{ width: pct(tokens.system) }} />
            <div className="bg-[var(--chart-2)]" style={{ width: pct(tokens.memories) }} />
            <div className="bg-[var(--chart-3)]" style={{ width: pct(tokens.summary) }} />
            <div className="bg-[var(--chart-4)]" style={{ width: pct(tokens.recent) }} />
          </div>
        </button>

        <div className="px-3 py-1 flex flex-col justify-center min-w-[130px]">
          <div className="flex items-center justify-between gap-2 text-[var(--muted-foreground)]">
            <span className="flex items-center gap-1 font-medium tracking-wide">
              <span className={`w-1.5 h-1.5 rounded-full ${m4Online ? "bg-[var(--success)] animate-pulse" : "bg-[var(--warning)]"}`} />
              M4 MINI
            </span>
            <span className={`font-mono ${m4Online ? "text-[var(--success)]" : "text-[var(--warning)]"}`}>
              {m4Online ? `${status?.m4_mini.latency_ms ?? 0}ms` : "Offline"}
            </span>
          </div>
          <div className="font-mono text-[var(--foreground)] mt-0.5 truncate max-w-[125px]">
            {status?.m4_mini.model || "qwen2.5:14b"}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button onClick={onOpenXray} className="lg:hidden px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs font-mono">
          {(totTok / 1000).toFixed(1)}k
        </button>
        <button
          onClick={onToggleCanvas}
          className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--secondary)] text-xs font-medium flex items-center gap-1.5"
        >
          <svg className="w-3.5 h-3.5 text-[var(--muted-foreground)]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <path d="M15 3v18" />
          </svg>
          <span className="hidden sm:inline">Canvas</span>
        </button>
        <button
          onClick={onOpenSettings}
          title="Settings & Model Tiers"
          className="p-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        </button>
      </div>
    </header>
  );
}
