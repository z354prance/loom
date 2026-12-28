import { useEffect, useState } from "react";
import { api } from "../api";
import type { AppSettings, Snippet, SpendAnalytics, SystemStatus } from "../types";

export type SettingsTab = "general" | "analytics" | "data" | "users";

interface Props {
  open: boolean;
  initialTab: SettingsTab;
  isAdmin: boolean;
  status: SystemStatus | null;
  onClose: () => void;
  onToast: (msg: string) => void;
  onRefreshStatus: () => void;
  onCapChanged?: (cap: number) => void;
  onLinksChanged?: (links: { obsidianUrl: string }) => void;
  onLogout: () => void;
}

export function SettingsModal({
  open,
  initialTab,
  isAdmin,
  status,
  onClose,
  onToast,
  onRefreshStatus,
  onCapChanged,
  onLinksChanged,
  onLogout
}: Props) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [hermesUrl, setHermesUrl] = useState("http://127.0.0.1:8642/v1");
  const [hermesApiKey, setHermesApiKey] = useState("");
  const [hermesDefaultModel, setHermesDefaultModel] = useState("");
  const [openrouterKey, setOpenrouterKey] = useState("");
  const [hindsightApiUrl, setHindsightApiUrl] = useState("http://127.0.0.1:8888");
  const [obsidianUrl, setObsidianUrl] = useState("obsidian://open?vault=vault");
  const [obsidianVaultPath, setObsidianVaultPath] = useState("/Users/jerrybrewer/Obsidian/vault");
  const [extraRootsText, setExtraRootsText] = useState("");
  const [localUrl, setLocalUrl] = useState("http://127.0.0.1:8000/v1");
  const [localModel, setLocalModel] = useState("Qwen3.5-9B-8bit");
  const [softCap, setSoftCap] = useState("0.50");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [saving, setSaving] = useState(false);

  const [analytics, setAnalytics] = useState<SpendAnalytics | null>(null);
  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [snipCmd, setSnipCmd] = useState("");
  const [snipLabel, setSnipLabel] = useState("");
  const [snipPrompt, setSnipPrompt] = useState("");
  const [backupCount, setBackupCount] = useState(0);

  const [users, setUsers] = useState<{ id: string; username: string; role: string; created_at: string }[]>([]);
  const [newUsername, setNewUsername] = useState("");
  const [newUserPass, setNewUserPass] = useState("");
  const [newUserRole, setNewUserRole] = useState("user");

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    if (!open) return;
    api.getSettings().then((s) => {
      setSettings(s);
      setHermesUrl(s.hermes_url || "http://127.0.0.1:8642/v1");
      setHermesDefaultModel(s.hermes_default_model || "");
      setHindsightApiUrl(s.hindsight_api_url || "http://127.0.0.1:8888");
      setObsidianUrl(s.obsidian_url || "obsidian://open?vault=vault");
      setObsidianVaultPath(s.obsidian_vault_path || "/Users/jerrybrewer/Obsidian/vault");
      setExtraRootsText(Array.isArray(s.artifact_extra_roots) ? s.artifact_extra_roots.join("\n") : "");
      setLocalUrl(s.local_url || "http://127.0.0.1:8000/v1");
      setLocalModel(s.local_model || "Qwen3.5-9B-8bit");
      setSoftCap(String(s.soft_task_cap_usd ?? 0.5));
      setWebhookUrl(s.webhook_url || "");
    }).catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open || tab !== "analytics") return;
    api.analytics().then(setAnalytics).catch(() => {});
  }, [open, tab]);

  useEffect(() => {
    if (!open || tab !== "data") return;
    api.listSnippets().then(setSnippets).catch(() => {});
    api.exportBackup().then((b) => setBackupCount((b.sqlite_backups || []).length)).catch(() => {});
  }, [open, tab]);

  useEffect(() => {
    if (!open || tab !== "users" || !isAdmin) return;
    api.listUsers().then(setUsers).catch(() => {});
  }, [open, tab, isAdmin]);

  if (!open) return null;

  async function save() {
    setSaving(true);
    try {
      const capVal = parseFloat(softCap) || 0.5;
      await api.saveSettings({
        hermes_url: hermesUrl.trim(),
        hermes_api_key: hermesApiKey.trim() || undefined,
        hermes_default_model: hermesDefaultModel.trim(),
        openrouter_api_key: openrouterKey.trim() || undefined,
        hindsight_api_url: hindsightApiUrl.trim(),
        obsidian_url: obsidianUrl.trim(),
        obsidian_vault_path: obsidianVaultPath.trim(),
        artifact_extra_roots: extraRootsText
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean),
        local_url: localUrl.trim(),
        local_model: localModel.trim(),
        soft_task_cap_usd: capVal,
        webhook_url: webhookUrl.trim()
      });
      setHermesApiKey("");
      setOpenrouterKey("");
      onCapChanged?.(capVal);
      onLinksChanged?.({ obsidianUrl: obsidianUrl.trim() });
      onToast("Settings saved");
      onRefreshStatus();
      onClose();
    } catch (err: any) {
      onToast(err.message || "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  async function syncCatalog() {
    try {
      const res = await api.syncCatalog();
      onToast(`Synced ${res.synced_count} OpenRouter model prices`);
    } catch (err: any) {
      onToast(err.message || "Catalog sync failed");
    }
  }

  const maxDaySpend = analytics ? Math.max(0.001, ...analytics.last_7_days.map((d) => d.spend_usd)) : 0.001;
  const hermesModels = status?.hermes.models || [];

  return (
    <div onClick={(e) => e.target === e.currentTarget && onClose()} className="fixed inset-0 bg-black/55 backdrop-blur-sm z-40 flex items-center justify-center p-3">
      <div className="w-full max-w-xl max-h-[90vh] bg-[var(--card)] border border-[var(--border)] bevel-panel rounded-2xl flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 pt-4 pb-3 border-b border-[var(--border)] space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold">Thin-Loom Settings &amp; Spend</h2>
              <p className="text-xs text-[var(--muted-foreground)] mt-0.5">Hermes Agent UI + Preview Shell + OpenRouter Telemetry</p>
            </div>
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-[var(--secondary)] text-[var(--muted-foreground)]">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--background)] border border-[var(--border)] text-xs">
            <button
              onClick={() => setTab("general")}
              className={`flex-1 py-1 rounded-md font-medium transition-colors ${
                tab === "general" ? "bg-[var(--card)] text-[var(--foreground)] border border-[var(--border)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              Connections
            </button>
            <button
              onClick={() => setTab("analytics")}
              className={`flex-1 py-1 rounded-md font-medium transition-colors ${
                tab === "analytics" ? "bg-[var(--card)] text-[var(--foreground)] border border-[var(--border)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              Spend &amp; Cache
            </button>
            <button
              onClick={() => setTab("data")}
              className={`flex-1 py-1 rounded-md font-medium transition-colors ${
                tab === "data" ? "bg-[var(--card)] text-[var(--foreground)] border border-[var(--border)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              Snippets &amp; Data
            </button>
            {isAdmin && (
              <button
                onClick={() => setTab("users")}
                className={`flex-1 py-1 rounded-md font-medium transition-colors ${
                  tab === "users" ? "bg-[var(--card)] text-[var(--foreground)] border border-[var(--border)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                }`}
              >
                Users
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {tab === "general" && (
            <>
              <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2.5">
                <div className="flex items-center justify-between font-semibold">
                  <span>Hermes Agent API (:8642/v1)</span>
                  <span className={`px-2 py-0.5 rounded-full ${status?.hermes.online ? "bg-[var(--success)]/15 text-[var(--success)]" : "bg-[var(--warning)]/15 text-[var(--warning)]"}`}>
                    {status?.hermes.online ? `Online · ${status.hermes.latency_ms}ms` : "Offline"}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={hermesUrl}
                    onChange={(e) => setHermesUrl(e.target.value)}
                    placeholder="http://127.0.0.1:8642/v1"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                  />
                  <input
                    type="password"
                    value={hermesApiKey}
                    onChange={(e) => setHermesApiKey(e.target.value)}
                    placeholder={settings?.hermes_api_key_masked || "Hermes API_SERVER_KEY"}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[var(--muted-foreground)]">Default Model Override (optional — leave blank for Hermes default)</label>
                  <input
                    type="text"
                    list="hermes-models-list"
                    value={hermesDefaultModel}
                    onChange={(e) => setHermesDefaultModel(e.target.value)}
                    placeholder="e.g. deepseek/deepseek-v4-pro or leave blank"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                  />
                  <datalist id="hermes-models-list">
                    {hermesModels.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-1.5">
                  <div className="flex items-center justify-between font-semibold">
                    <span>OpenRouter Credits Key</span>
                    <span className={`px-2 py-0.5 rounded-full ${status?.credits.configured ? "bg-[var(--success)]/15 text-[var(--success)]" : "bg-[var(--warning)]/15 text-[var(--warning)]"}`}>
                      {status?.credits.configured ? "Connected" : "Needs Key"}
                    </span>
                  </div>
                  <input
                    type="password"
                    value={openrouterKey}
                    onChange={(e) => setOpenrouterKey(e.target.value)}
                    placeholder={settings?.openrouter_api_key_masked || "sk-or-v1-..."}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                  />
                  <div className="text-[11px] text-[var(--muted-foreground)]">Used only for balance &amp; spend tracking.</div>
                </div>

                <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-1.5">
                  <div className="flex items-center justify-between font-semibold">
                    <span>M4 Mac Mini (Status Pill)</span>
                    <span className={`px-2 py-0.5 rounded-full ${status?.m4_mini.online ? "bg-[var(--success)]/15 text-[var(--success)]" : "bg-[var(--warning)]/15 text-[var(--warning)]"}`}>
                      {status?.m4_mini.online ? `${status.m4_mini.latency_ms}ms LAN` : "Offline"}
                    </span>
                  </div>
                  <input
                    type="text"
                    value={localUrl}
                    onChange={(e) => setLocalUrl(e.target.value)}
                    placeholder="http://127.0.0.1:8000/v1"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                  />
                  <input
                    type="text"
                    value={localModel}
                    onChange={(e) => setLocalModel(e.target.value)}
                    placeholder="Qwen3.5-9B-8bit"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-1.5">
                  <label className="font-semibold">Hindsight API URL (Built-in Browser)</label>
                  <input
                    type="text"
                    value={hindsightApiUrl}
                    onChange={(e) => setHindsightApiUrl(e.target.value)}
                    placeholder="http://127.0.0.1:8888"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                  />
                </div>
                <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-1.5">
                  <label className="font-semibold">Obsidian Vault Path (Built-in Browser)</label>
                  <input
                    type="text"
                    value={obsidianVaultPath}
                    onChange={(e) => setObsidianVaultPath(e.target.value)}
                    placeholder="~/Obsidian/vault"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-1.5">
                <label className="font-semibold">Extra Allowed Read-Only Roots (File Viewer)</label>
                <textarea
                  rows={2}
                  value={extraRootsText}
                  onChange={(e) => setExtraRootsText(e.target.value)}
                  placeholder="/Users/jerrybrewer/.hermes"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)] resize-none"
                />
                <div className="text-[11px] text-[var(--muted-foreground)]">One absolute directory path per line. The Obsidian vault is always included.</div>
              </div>

              <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-1.5">
                <label className="font-semibold">Obsidian App URI (Optional Link)</label>
                <input
                  type="text"
                  value={obsidianUrl}
                  onChange={(e) => setObsidianUrl(e.target.value)}
                  placeholder="obsidian://open?vault=vault"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                />
              </div>

              <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold">Soft Per-Task Spend Alert ($)</div>
                  <div className="text-[var(--muted-foreground)]">Warn when a single task crosses this spend threshold</div>
                </div>
                <input
                  type="number"
                  step="0.10"
                  min="0.05"
                  value={softCap}
                  onChange={(e) => setSoftCap(e.target.value)}
                  className="w-24 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono text-right focus:outline-none focus:border-[var(--primary)]"
                />
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl border border-[var(--border)] bg-[var(--background)]">
                <div>
                  <div className="font-semibold">OpenRouter Pricing Catalog</div>
                  <div className="text-[var(--muted-foreground)]">Fallback cost estimator if Hermes omits usage.cost</div>
                </div>
                <button type="button" onClick={syncCatalog} className="px-2.5 py-1 rounded-md border border-[var(--border)] hover:bg-[var(--secondary)] font-medium">
                  Sync Prices
                </button>
              </div>
            </>
          )}

          {tab === "analytics" && (
            analytics ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)]">
                    <div className="text-[var(--muted-foreground)]">Total Spend</div>
                    <div className="text-sm font-mono font-semibold mt-0.5">${analytics.totals.total_spend_usd.toFixed(4)}</div>
                  </div>
                  <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)]">
                    <div className="text-[var(--muted-foreground)]">Calls Logged</div>
                    <div className="text-sm font-mono font-semibold mt-0.5">{analytics.totals.total_calls}</div>
                  </div>
                  <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)]">
                    <div className="text-[var(--muted-foreground)]">Avg Cache Hit</div>
                    <div className="text-sm font-mono font-semibold mt-0.5 text-[var(--success)]">{analytics.totals.avg_cache_pct}%</div>
                  </div>
                  <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)]">
                    <div className="text-[var(--muted-foreground)]">Zero-Cost Turns</div>
                    <div className="text-sm font-mono font-semibold mt-0.5">{analytics.totals.local_free_turns}</div>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2.5">
                  <div className="font-semibold">Last 7 Days Spend</div>
                  <div className="grid grid-cols-7 gap-1.5 items-end h-28 pt-2">
                    {analytics.last_7_days.map((d) => {
                      const pct = Math.max(4, Math.round((d.spend_usd / maxDaySpend) * 100));
                      return (
                        <div key={d.date} className="flex flex-col items-center gap-1 h-full justify-end">
                          <div className="w-full rounded-t bg-[var(--primary)]/80" style={{ height: `${pct}%` }} title={`${d.date}: $${d.spend_usd.toFixed(4)} (${d.calls} calls)`} />
                          <span className="font-mono text-[10px] text-[var(--muted-foreground)]">{d.date.slice(5)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {analytics.top_tasks.length > 0 && (
                  <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2">
                    <div className="font-semibold">Top Tasks by Spend</div>
                    {analytics.top_tasks.map((t) => (
                      <div key={t.id} className="flex items-center justify-between gap-2 py-1 border-b border-[var(--border)]/50 last:border-0">
                        <span className="truncate">{t.title}</span>
                        <span className="font-mono shrink-0">${t.total_cost_usd.toFixed(4)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="py-8 text-center text-[var(--muted-foreground)]">Loading spend analytics...</div>
            )
          )}

          {tab === "data" && (
            <div className="space-y-5">
              <div className="space-y-2.5">
                <div className="font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">Custom / Slash Snippets</div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!snipCmd.trim() || !snipPrompt.trim()) return;
                    const s = await api.saveSnippet(snipCmd.trim(), snipLabel.trim() || snipCmd.trim(), snipPrompt.trim());
                    setSnippets((prev) => [...prev.filter((x) => x.command !== s.command), s]);
                    setSnipCmd("");
                    setSnipLabel("");
                    setSnipPrompt("");
                    onToast(`Saved /${s.command}`);
                  }}
                  className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="/command (e.g. vault)"
                      value={snipCmd}
                      onChange={(e) => setSnipCmd(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                    />
                    <input
                      type="text"
                      placeholder="Short label"
                      value={snipLabel}
                      onChange={(e) => setSnipLabel(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] focus:outline-none focus:border-[var(--primary)]"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Prompt template..."
                      value={snipPrompt}
                      onChange={(e) => setSnipPrompt(e.target.value)}
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] focus:outline-none focus:border-[var(--primary)]"
                    />
                    <button type="submit" className="px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold">
                      Add
                    </button>
                  </div>
                </form>

                {snippets.map((s) => (
                  <div key={s.command} className="p-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-[var(--primary)] font-semibold">/{s.command} <span className="font-sans text-[var(--foreground)] font-normal">· {s.label}</span></div>
                      <div className="text-[11px] text-[var(--muted-foreground)] truncate">{s.prompt}</div>
                    </div>
                    <button
                      onClick={async () => {
                        await api.deleteSnippet(s.command);
                        setSnippets((prev) => prev.filter((x) => x.command !== s.command));
                      }}
                      className="px-2 py-1 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--error)]"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>

              <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2">
                <div className="font-semibold">Webhook Notification (Optional)</div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="Discord / ntfy / HTTP webhook URL"
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await api.saveSettings({ webhook_url: webhookUrl.trim() });
                        const res = await api.testWebhook();
                        onToast(`Webhook OK (${res.detail})`);
                      } catch (err: any) {
                        onToast(err.message || "Webhook failed");
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--secondary)] shrink-0"
                  >
                    Test
                  </button>
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold">Backups ({backupCount} nightly DB snapshots)</div>
                  <div className="text-[var(--muted-foreground)]">Export snippets &amp; connection settings as JSON</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const data = await api.exportBackup();
                    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = "loom-backup.json";
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--secondary)] font-medium shrink-0"
                >
                  Export JSON
                </button>
              </div>
            </div>
          )}

          {tab === "users" && isAdmin && (
            <div className="space-y-4">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newUsername.trim() || newUserPass.length < 6) return;
                  try {
                    const u = await api.createUser(newUsername.trim(), newUserPass, newUserRole);
                    setUsers((prev) => [...prev, { ...u, created_at: new Date().toISOString() }]);
                    setNewUsername("");
                    setNewUserPass("");
                    onToast(`Created user "${u.username}"`);
                  } catch (err: any) {
                    onToast(err.message || "Failed to create user");
                  }
                }}
                className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2.5"
              >
                <div className="font-semibold">Add User</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Username"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)]"
                  />
                  <input
                    type="password"
                    placeholder="Password (6+ chars)"
                    value={newUserPass}
                    onChange={(e) => setNewUserPass(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)]"
                  />
                  <select
                    value={newUserRole}
                    onChange={(e) => setNewUserRole(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)]"
                  >
                    <option value="user">user</option>
                    <option value="admin">admin</option>
                  </select>
                </div>
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold">
                  Create User
                </button>
              </form>

              <div className="space-y-2">
                {users.map((u) => (
                  <div key={u.id} className="p-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{u.username}</span>
                      <span className="px-1.5 py-0.5 rounded bg-[var(--secondary)] font-mono text-[10px]">{u.role}</span>
                    </div>
                    <button
                      onClick={async () => {
                        try {
                          await api.deleteUser(u.id);
                          setUsers((prev) => prev.filter((x) => x.id !== u.id));
                          onToast("User deleted");
                        } catch (err: any) {
                          onToast(err.message || "Could not delete user");
                        }
                      }}
                      className="px-2 py-1 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--error)]"
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[var(--border)] flex items-center justify-between gap-2 bg-[var(--background)]/60">
          <button
            type="button"
            onClick={onLogout}
            className="px-3 py-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--secondary)] text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          >
            Sign Out
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--secondary)] text-xs"
            >
              Close
            </button>
            {tab === "general" && (
              <button
                type="button"
                onClick={save}
                disabled={saving}
                className="px-4 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] text-xs font-semibold hover:opacity-90 disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Settings"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
