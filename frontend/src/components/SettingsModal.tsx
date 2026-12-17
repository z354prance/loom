import { useEffect, useState } from "react";
import { api } from "../api";
import type { AgentProfile, AppSettings, Automation, McpServer, Snippet, SpendAnalytics, SystemStatus, TierConfig } from "../types";

export type SettingsTab = "general" | "analytics" | "mcp" | "agents" | "automations" | "users";

interface Props {
  open: boolean;
  initialTab: SettingsTab;
  isAdmin: boolean;
  status: SystemStatus | null;
  onClose: () => void;
  onToast: (msg: string) => void;
  onRefreshStatus: () => void;
  onCapChanged?: (cap: number) => void;
  onAgentsChanged?: () => void;
  onLogout: () => void;
}

const BIAS_LABELS: Record<number, string> = {
  1: "Max Savings",
  2: "Lean Savings",
  3: "Balanced",
  4: "Quality Leaning",
  5: "Max Quality"
};

export function SettingsModal({ open, initialTab, isAdmin, status, onClose, onToast, onRefreshStatus, onCapChanged, onAgentsChanged, onLogout }: Props) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [localUrl, setLocalUrl] = useState("");
  const [localModel, setLocalModel] = useState("");
  const [githubToken, setGithubToken] = useState("");
  const [softCap, setSoftCap] = useState("0.50");
  const [bias, setBias] = useState(3);
  const [imageDirector, setImageDirector] = useState(true);
  const [tiers, setTiers] = useState<Record<string, TierConfig>>({});
  const [catalogModels, setCatalogModels] = useState<{ id: string; name: string }[]>([]);
  const [recommendations, setRecommendations] = useState<
    { tier: string; label: string; current: string; suggested: string; reason: string }[]
  >([]);
  const [saving, setSaving] = useState(false);

  const [analytics, setAnalytics] = useState<SpendAnalytics | null>(null);
  const [mcpServers, setMcpServers] = useState<McpServer[]>([]);
  const [mcpName, setMcpName] = useState("");
  const [mcpUrl, setMcpUrl] = useState("");
  const [mcpKey, setMcpKey] = useState("");
  const [mcpBusy, setMcpBusy] = useState(false);

  const [automations, setAutomations] = useState<Automation[]>([]);
  const [autoName, setAutoName] = useState("");
  const [autoPrompt, setAutoPrompt] = useState("");
  const [autoHours, setAutoHours] = useState("24");
  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [snipCmd, setSnipCmd] = useState("");
  const [snipLabel, setSnipLabel] = useState("");
  const [snipPrompt, setSnipPrompt] = useState("");
  const [backupCount, setBackupCount] = useState(0);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [agName, setAgName] = useState("");
  const [agDesc, setAgDesc] = useState("");
  const [agMode, setAgMode] = useState("auto");
  const [agTools, setAgTools] = useState("all");
  const [agPrompt, setAgPrompt] = useState("");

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
      setLocalUrl(s.local_url);
      setLocalModel(s.local_model);
      setSoftCap(String(s.soft_task_cap_usd ?? 0.5));
      setBias(s.bias);
      setImageDirector(s.image_director_enabled ?? true);
      setWebhookUrl(s.webhook_url || "");
      setTiers(s.tiers || {});
    }).catch(() => {});
    api.listCatalog("").then(setCatalogModels).catch(() => {});
    api.catalogRecommendations().then((r) => setRecommendations(r.recommendations || [])).catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open || tab !== "analytics") return;
    api.analytics().then(setAnalytics).catch(() => {});
  }, [open, tab]);

  useEffect(() => {
    if (!open || tab !== "mcp") return;
    api.listMcpServers().then(setMcpServers).catch(() => {});
  }, [open, tab]);

  useEffect(() => {
    if (!open || tab !== "automations") return;
    api.listAutomations().then(setAutomations).catch(() => {});
    api.listSnippets().then(setSnippets).catch(() => {});
    api.exportBackup().then((b) => setBackupCount((b.sqlite_backups || []).length)).catch(() => {});
  }, [open, tab]);

  useEffect(() => {
    if (!open || tab !== "agents") return;
    api.listAgents().then(setAgents).catch(() => {});
  }, [open, tab]);

  useEffect(() => {
    if (!open || tab !== "users" || !isAdmin) return;
    api.listUsers().then(setUsers).catch(() => {});
  }, [open, tab, isAdmin]);

  if (!open) return null;

  const availableLocalModels = status?.m4_mini.available_models || [];

  async function save() {
    setSaving(true);
    try {
      const capVal = parseFloat(softCap) || 0.5;
      await api.saveSettings({
        openrouter_api_key: apiKey.trim() || undefined,
        local_url: localUrl.trim(),
        local_model: localModel.trim(),
        github_token: githubToken.trim() || undefined,
        soft_task_cap_usd: capVal,
        bias,
        image_director_enabled: imageDirector,
        webhook_url: webhookUrl.trim(),
        tiers
      });
      setApiKey("");
      setGithubToken("");
      onCapChanged?.(capVal);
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
      setCatalogModels(await api.listCatalog(""));
      const recs = await api.catalogRecommendations();
      setRecommendations(recs.recommendations || []);
      onToast(`Synced ${res.synced_count} OpenRouter models`);
    } catch (err: any) {
      onToast(err.message || "Catalog sync failed");
    }
  }

  const maxDaySpend = analytics ? Math.max(0.001, ...analytics.last_7_days.map((d) => d.spend_usd)) : 0.001;

  return (
    <div onClick={(e) => e.target === e.currentTarget && onClose()} className="fixed inset-0 bg-black/55 backdrop-blur-sm z-40 flex items-center justify-center p-3">
      <div className="w-full max-w-xl max-h-[90vh] bg-[var(--card)] border border-[var(--border)] bevel-panel rounded-2xl flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 pt-4 pb-3 border-b border-[var(--border)] space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold">Loom Settings &amp; Telemetry</h2>
              <p className="text-xs text-[var(--muted-foreground)] mt-0.5">Minimal config · Auto-failover enabled</p>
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
              General &amp; Models
            </button>
            <button
              onClick={() => setTab("analytics")}
              className={`flex-1 py-1 rounded-md font-medium transition-colors ${
                tab === "analytics" ? "bg-[var(--card)] text-[var(--foreground)] border border-[var(--border)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              Spend &amp; Cache Savings
            </button>
            <button
              onClick={() => setTab("mcp")}
              className={`flex-1 py-1 rounded-md font-medium transition-colors ${
                tab === "mcp" ? "bg-[var(--card)] text-[var(--foreground)] border border-[var(--border)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              MCP
            </button>
            <button
              onClick={() => setTab("agents")}
              className={`flex-1 py-1 rounded-md font-medium transition-colors ${
                tab === "agents" ? "bg-[var(--card)] text-[var(--foreground)] border border-[var(--border)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              Agents
            </button>
            <button
              onClick={() => setTab("automations")}
              className={`flex-1 py-1 rounded-md font-medium transition-colors ${
                tab === "automations" ? "bg-[var(--card)] text-[var(--foreground)] border border-[var(--border)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              Auto &amp; Data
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
          {tab === "general" ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-1.5">
                  <div className="flex items-center justify-between font-semibold">
                    <span>OpenRouter API</span>
                    <span className={`px-2 py-0.5 rounded-full ${status?.credits.configured ? "bg-[var(--success)]/15 text-[var(--success)]" : "bg-[var(--warning)]/15 text-[var(--warning)]"}`}>
                      {status?.credits.configured ? "Connected" : "Needs Key"}
                    </span>
                  </div>
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={settings?.openrouter_api_key_masked || "sk-or-v1-..."}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                  />
                </div>

                <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-1.5">
                  <div className="flex items-center justify-between font-semibold">
                    <span>M4 Mac Mini (24GB)</span>
                    <span className={`px-2 py-0.5 rounded-full ${status?.m4_mini.online ? "bg-[var(--success)]/15 text-[var(--success)]" : "bg-[var(--warning)]/15 text-[var(--warning)]"}`}>
                      {status?.m4_mini.online ? `${status.m4_mini.latency_ms}ms LAN` : "Offline"}
                    </span>
                  </div>
                  <input
                    type="text"
                    value={localUrl}
                    onChange={(e) => setLocalUrl(e.target.value)}
                    placeholder="http://10.0.0.7:11434/v1"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold">Local Model (M4 Mini)</label>
                    {availableLocalModels.length > 0 && (
                      <span className="text-[var(--success)] font-mono">{availableLocalModels.length} detected</span>
                    )}
                  </div>
                  {availableLocalModels.length > 0 ? (
                    <select
                      value={localModel}
                      onChange={(e) => setLocalModel(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                    >
                      {!availableLocalModels.includes(localModel) && localModel && (
                        <option value={localModel}>{localModel}</option>
                      )}
                      {availableLocalModels.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={localModel}
                      onChange={(e) => setLocalModel(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                    />
                  )}
                </div>

                <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-1.5">
                  <label className="font-semibold">GitHub Token (Optional)</label>
                  <input
                    type="password"
                    value={githubToken}
                    onChange={(e) => setGithubToken(e.target.value)}
                    placeholder={settings?.github_token_masked || "ghp_..."}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Auto-Router Cost / Quality Bias</span>
                  <span className="px-2 py-0.5 rounded-full bg-[var(--primary)]/15 text-[var(--primary)] font-mono font-medium">
                    {BIAS_LABELS[bias]}
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  value={bias}
                  onChange={(e) => setBias(Number(e.target.value))}
                  className="w-full accent-[var(--primary)] cursor-pointer"
                />
                <div className="flex justify-between text-[var(--muted-foreground)]">
                  <span>Max Savings (M4 Heavy)</span>
                  <span>Max Quality (Frontier)</span>
                </div>
              </div>

              <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold">Soft Per-Task Spend Alert ($)</div>
                  <div className="text-[var(--muted-foreground)]">Warn before exceeding this amount on a single task</div>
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

              <label className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <div className="font-semibold">M4 Image Director ($0)</div>
                  <div className="text-[var(--muted-foreground)]">Auto-pick best image model, aspect ratio &amp; rewrite prompt on M4 Mini</div>
                </div>
                <input
                  type="checkbox"
                  checked={imageDirector}
                  onChange={(e) => setImageDirector(e.target.checked)}
                  className="w-4 h-4 accent-[var(--primary)]"
                />
              </label>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">Curated Tiers (Editable)</h3>
                  <button onClick={syncCatalog} className="px-2.5 py-1 rounded-md border border-[var(--border)] hover:bg-[var(--secondary)] font-medium">
                    Sync OpenRouter Catalog
                  </button>
                </div>
                <datalist id="openrouter-catalog-list">
                  {catalogModels.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </datalist>
                {recommendations.length > 0 && (
                  <div className="p-3 rounded-xl border border-[var(--primary)]/40 bg-[var(--primary)]/5 space-y-2">
                    <div className="font-semibold text-[var(--primary)]">Smart Model Suggestions</div>
                    {recommendations.map((rec) => (
                      <div key={rec.tier} className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="min-w-0">
                          <span className="font-semibold">{rec.label}:</span>{" "}
                          <span className="font-mono">{rec.suggested}</span>{" "}
                          <span className="text-[var(--muted-foreground)]">({rec.reason})</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setTiers((prev) => ({
                              ...prev,
                              [rec.tier]: { ...prev[rec.tier], primary: rec.suggested }
                            }));
                            setRecommendations((prev) => prev.filter((r) => r.tier !== rec.tier));
                            onToast(`Applied ${rec.suggested} — click Save Settings`);
                          }}
                          className="px-2 py-0.5 rounded bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold shrink-0"
                        >
                          Apply
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {Object.entries(tiers).map(([key, tier]) => (
                  <div key={key} className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2">
                    <div className="font-semibold">{tier.label}</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <span className="text-[var(--muted-foreground)]">Primary</span>
                        <input
                          type="text"
                          list="openrouter-catalog-list"
                          value={tier.primary}
                          onChange={(e) =>
                            setTiers((prev) => ({
                              ...prev,
                              [key]: { ...prev[key], primary: e.target.value }
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                        />
                      </div>
                      <div className="space-y-1">
                        <span className="text-[var(--muted-foreground)]">Fallbacks (comma-separated)</span>
                        <input
                          type="text"
                          value={tier.fallbacks.join(", ")}
                          onChange={(e) =>
                            setTiers((prev) => ({
                              ...prev,
                              [key]: {
                                ...prev[key],
                                fallbacks: e.target.value
                                  .split(",")
                                  .map((s) => s.trim())
                                  .filter(Boolean)
                              }
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : tab === "mcp" ? (
            <div className="space-y-4">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!mcpName.trim() || !mcpUrl.trim()) return;
                  setMcpBusy(true);
                  try {
                    const srv = await api.addMcpServer(mcpName.trim(), mcpUrl.trim(), mcpKey.trim());
                    setMcpServers((prev) => [...prev, srv]);
                    setMcpName("");
                    setMcpUrl("");
                    setMcpKey("");
                    onToast(srv.last_error ? `Added with error: ${srv.last_error}` : `Discovered ${srv.tool_count} MCP tools`);
                  } catch (err: any) {
                    onToast(err.message || "Failed to add MCP server");
                  } finally {
                    setMcpBusy(false);
                  }
                }}
                className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2.5"
              >
                <div className="font-semibold">Add HTTP MCP Server</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Name (e.g. Home Assistant)"
                    value={mcpName}
                    onChange={(e) => setMcpName(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] focus:outline-none focus:border-[var(--primary)]"
                  />
                  <input
                    type="url"
                    placeholder="http://10.0.0.x:8123/mcp"
                    value={mcpUrl}
                    onChange={(e) => setMcpUrl(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    placeholder="Bearer Token (optional)"
                    value={mcpKey}
                    onChange={(e) => setMcpKey(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                  />
                  <button
                    type="submit"
                    disabled={mcpBusy || !mcpName.trim() || !mcpUrl.trim()}
                    className="px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold disabled:opacity-40"
                  >
                    {mcpBusy ? "Connecting..." : "Add & Discover Tools"}
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                {mcpServers.length === 0 ? (
                  <div className="py-8 text-center text-[var(--muted-foreground)]">
                    No MCP servers configured yet. Add any Streamable HTTP MCP endpoint above.
                  </div>
                ) : (
                  mcpServers.map((s) => (
                    <div key={s.id} className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold flex items-center gap-2">
                            <span>{s.name}</span>
                            <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${s.enabled ? "bg-[var(--success)]/15 text-[var(--success)]" : "bg-[var(--secondary)] text-[var(--muted-foreground)]"}`}>
                              {s.enabled ? `${s.tool_count} tools` : "Disabled"}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-[var(--muted-foreground)] truncate">{s.url}</div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={async () => {
                              const updated = await api.toggleMcpServer(s.id, !s.enabled);
                              setMcpServers((prev) => prev.map((x) => (x.id === s.id ? updated : x)));
                            }}
                            className="px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--secondary)]"
                          >
                            {s.enabled ? "Disable" : "Enable"}
                          </button>
                          <button
                            onClick={async () => {
                              const updated = await api.syncMcpServer(s.id);
                              setMcpServers((prev) => prev.map((x) => (x.id === s.id ? updated : x)));
                              onToast(updated.last_error ? `Sync error: ${updated.last_error}` : `Synced ${updated.tool_count} tools`);
                            }}
                            className="px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--secondary)]"
                          >
                            Sync
                          </button>
                          <button
                            onClick={async () => {
                              await api.deleteMcpServer(s.id);
                              setMcpServers((prev) => prev.filter((x) => x.id !== s.id));
                              onToast("MCP server removed");
                            }}
                            className="px-2 py-1 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--error)]"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                      {s.last_error && (
                        <div className="text-[11px] text-[var(--error)] font-mono">{s.last_error}</div>
                      )}
                      {s.tools.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {s.tools.slice(0, 12).map((t) => (
                            <span key={t} className="px-1.5 py-0.5 rounded bg-[var(--card)] border border-[var(--border)] font-mono text-[10px] text-[var(--muted-foreground)]">
                              {t}
                            </span>
                          ))}
                          {s.tools.length > 12 && (
                            <span className="text-[10px] text-[var(--muted-foreground)]">+{s.tools.length - 12} more</span>
                          )}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : tab === "agents" ? (
            <div className="space-y-4">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!agName.trim()) return;
                  const saved = await api.saveAgent({
                    name: agName.trim(),
                    description: agDesc.trim(),
                    mode: agMode,
                    tool_group: agTools,
                    system_prompt: agPrompt.trim()
                  });
                  setAgents((prev) => [...prev.filter((x) => x.id !== saved.id), saved]);
                  setAgName("");
                  setAgDesc("");
                  setAgPrompt("");
                  onAgentsChanged?.();
                  onToast(`Saved agent "${saved.name}"`);
                }}
                className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2.5"
              >
                <div className="font-semibold">Create Custom Agent</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Agent Name (e.g. Security Auditor)"
                    value={agName}
                    onChange={(e) => setAgName(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] focus:outline-none focus:border-[var(--primary)]"
                  />
                  <input
                    type="text"
                    placeholder="Short description"
                    value={agDesc}
                    onChange={(e) => setAgDesc(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] focus:outline-none focus:border-[var(--primary)]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={agMode}
                    onChange={(e) => setAgMode(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)]"
                  >
                    <option value="auto">Default Mode: Auto</option>
                    <option value="local">M4 Local ($0)</option>
                    <option value="fast">Fast Cloud</option>
                    <option value="frontier">Frontier / Code</option>
                    <option value="reasoning">Deep Reasoning</option>
                  </select>
                  <select
                    value={agTools}
                    onChange={(e) => setAgTools(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)]"
                  >
                    <option value="all">Tools: All + MCP</option>
                    <option value="workspace">Tools: Workspace &amp; Code</option>
                    <option value="web">Tools: Web &amp; Docs</option>
                    <option value="none">Tools: Chat Only</option>
                  </select>
                </div>
                <textarea
                  rows={2}
                  placeholder="Role system prompt instructions..."
                  value={agPrompt}
                  onChange={(e) => setAgPrompt(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] focus:outline-none focus:border-[var(--primary)] resize-none"
                />
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold">
                  Save Agent
                </button>
              </form>

              <div className="space-y-2">
                {agents.map((a) => (
                  <div key={a.id} className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-semibold flex items-center gap-2">
                        <span>{a.name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-[var(--secondary)] font-mono text-[10px] text-[var(--muted-foreground)]">
                          {a.mode} · {a.tool_group}
                        </span>
                      </div>
                      {a.description && <div className="text-[11px] text-[var(--muted-foreground)]">{a.description}</div>}
                    </div>
                    {a.id !== "general" && (
                      <button
                        onClick={async () => {
                          await api.deleteAgent(a.id);
                          setAgents((prev) => prev.filter((x) => x.id !== a.id));
                          onAgentsChanged?.();
                          onToast("Agent removed");
                        }}
                        className="px-2 py-1 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--error)] shrink-0"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : tab === "automations" ? (
            <div className="space-y-5">
              <div className="space-y-2.5">
                <div className="font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">Scheduled Automations</div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!autoName.trim() || !autoPrompt.trim()) return;
                    const created = await api.createAutomation(autoName.trim(), autoPrompt.trim(), "auto", Number(autoHours) || 24);
                    setAutomations((prev) => [...prev, created]);
                    setAutoName("");
                    setAutoPrompt("");
                    onToast("Automation scheduled");
                  }}
                  className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      placeholder="Name (e.g. Daily Brief)"
                      value={autoName}
                      onChange={(e) => setAutoName(e.target.value)}
                      className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] focus:outline-none focus:border-[var(--primary)]"
                    />
                    <input
                      type="number"
                      min="1"
                      max="720"
                      value={autoHours}
                      onChange={(e) => setAutoHours(e.target.value)}
                      placeholder="Hours"
                      title="Run every N hours"
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Prompt to run on schedule..."
                      value={autoPrompt}
                      onChange={(e) => setAutoPrompt(e.target.value)}
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] focus:outline-none focus:border-[var(--primary)]"
                    />
                    <button type="submit" className="px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold">
                      Add
                    </button>
                  </div>
                </form>

                {automations.map((a) => (
                  <div key={a.id} className="p-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold flex items-center gap-2">
                        <span>{a.name}</span>
                        <span className="font-mono text-[10px] text-[var(--muted-foreground)]">every {a.interval_hours}h</span>
                      </div>
                      <div className="text-[11px] text-[var(--muted-foreground)] truncate">{a.prompt}</div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={async () => {
                          onToast(`Running ${a.name}...`);
                          await api.runAutomationNow(a.id);
                          onToast("Automation completed — check sidebar");
                        }}
                        className="px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--secondary)]"
                      >
                        Run
                      </button>
                      <button
                        onClick={async () => {
                          const u = await api.toggleAutomation(a.id, !a.enabled);
                          setAutomations((prev) => prev.map((x) => (x.id === a.id ? u : x)));
                        }}
                        className="px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--secondary)]"
                      >
                        {a.enabled ? "Pause" : "Resume"}
                      </button>
                      <button
                        onClick={async () => {
                          await api.deleteAutomation(a.id);
                          setAutomations((prev) => prev.filter((x) => x.id !== a.id));
                        }}
                        className="px-2 py-1 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--error)]"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>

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
                      placeholder="/command (e.g. standup)"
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
                      placeholder="Expanded prompt text..."
                      value={snipPrompt}
                      onChange={(e) => setSnipPrompt(e.target.value)}
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] focus:outline-none focus:border-[var(--primary)]"
                    />
                    <button type="submit" className="px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold">
                      Save
                    </button>
                  </div>
                </form>

                <div className="space-y-1.5">
                  {snippets.map((s) => (
                    <div key={s.command} className="px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-[var(--primary)] font-semibold">/{s.command}</span>{" "}
                        <span className="text-[var(--muted-foreground)]">· {s.label}</span>
                      </div>
                      <button
                        onClick={async () => {
                          await api.deleteSnippet(s.command);
                          setSnippets((prev) => prev.filter((x) => x.command !== s.command));
                        }}
                        className="text-[var(--muted-foreground)] hover:text-[var(--error)]"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2.5">
                <div>
                  <div className="font-semibold">Webhook Notifications (Discord / ntfy / HTTP)</div>
                  <div className="text-[var(--muted-foreground)]">Get pinged when scheduled automations finish</div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://discord.com/api/webhooks/... or https://ntfy.sh/loom"
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] font-mono focus:outline-none focus:border-[var(--primary)]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await api.saveSettings({ webhook_url: webhookUrl.trim() });
                      onToast("Webhook URL saved");
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--secondary)] font-medium"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await api.saveSettings({ webhook_url: webhookUrl.trim() });
                        const res = await api.testWebhook();
                        onToast(`Webhook sent (${res.detail})`);
                      } catch (err: any) {
                        onToast(err.message || "Webhook test failed");
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold"
                  >
                    Test
                  </button>
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-semibold">Backup &amp; Restore</div>
                    <div className="text-[var(--muted-foreground)]">{backupCount} nightly SQLite snapshots stored in /data/backups/</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={async () => {
                      const data = await api.exportBackup();
                      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `loom-backup-${new Date().toISOString().slice(0, 10)}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                      onToast("Backup exported");
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--secondary)] font-medium"
                  >
                    Export JSON
                  </button>
                  <label className="px-3 py-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--secondary)] font-medium cursor-pointer">
                    Import JSON
                    <input
                      type="file"
                      accept="application/json"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        try {
                          const parsed = JSON.parse(await file.text());
                          const res = await api.importBackup(parsed);
                          onToast(`Restored backup (${res.imported_memories} new memories)`);
                        } catch (err: any) {
                          onToast(err.message || "Invalid backup file");
                        }
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
          ) : tab === "users" ? (
            <div className="space-y-4">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newUsername.trim() || newUserPass.length < 6) return;
                  try {
                    await api.createUser(newUsername.trim(), newUserPass, newUserRole);
                    setNewUsername("");
                    setNewUserPass("");
                    setUsers(await api.listUsers());
                    onToast("User created");
                  } catch (err: any) {
                    onToast(err.message || "Could not create user");
                  }
                }}
                className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-2.5"
              >
                <div className="font-semibold">Add User Account</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Username"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] focus:outline-none focus:border-[var(--primary)]"
                  />
                  <input
                    type="password"
                    placeholder="Password (6+ chars)"
                    value={newUserPass}
                    onChange={(e) => setNewUserPass(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] focus:outline-none focus:border-[var(--primary)]"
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
                  <div key={u.id} className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{u.username}</span>
                      <span className="px-1.5 py-0.5 rounded bg-[var(--secondary)] font-mono text-[var(--muted-foreground)]">{u.role}</span>
                    </div>
                    <button
                      onClick={async () => {
                        try {
                          await api.deleteUser(u.id);
                          setUsers((prev) => prev.filter((x) => x.id !== u.id));
                          onToast("User removed");
                        } catch (err: any) {
                          onToast(err.message || "Cannot remove user");
                        }
                      }}
                      className="px-2 py-1 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--error)]"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {analytics ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)]">
                      <div className="text-[var(--muted-foreground)]">Total Spend</div>
                      <div className="text-sm font-mono font-semibold mt-0.5">${analytics.totals.total_spend_usd.toFixed(3)}</div>
                    </div>
                    <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)]">
                      <div className="text-[var(--muted-foreground)]">M4 Free Turns</div>
                      <div className="text-sm font-mono font-semibold text-[var(--success)] mt-0.5">{analytics.totals.local_free_turns}</div>
                    </div>
                    <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)]">
                      <div className="text-[var(--muted-foreground)]">Avg Cache Hit</div>
                      <div className="text-sm font-mono font-semibold text-[var(--primary)] mt-0.5">{analytics.totals.avg_cache_pct}%</div>
                    </div>
                    <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--background)]">
                      <div className="text-[var(--muted-foreground)]">Cached Tokens</div>
                      <div className="text-sm font-mono font-semibold mt-0.5">{analytics.totals.total_cached_tokens.toLocaleString()}</div>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)] space-y-3">
                    <div className="font-semibold">Last 7 Days Spend</div>
                    <div className="h-28 flex items-end gap-2 pt-2">
                      {analytics.last_7_days.map((d) => {
                        const hPct = Math.max(6, Math.round((d.spend_usd / maxDaySpend) * 100));
                        return (
                          <div key={d.date} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                            <div
                              title={`${d.date}: $${d.spend_usd.toFixed(4)} (${d.calls} calls)`}
                              className="w-full rounded-t-md bg-[var(--primary)]/80 hover:bg-[var(--primary)] transition-colors"
                              style={{ height: `${hPct}%` }}
                            />
                            <span className="font-mono text-[11px] text-[var(--muted-foreground)]">{d.date.slice(5)}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">Top Tasks by Spend</div>
                    {analytics.top_tasks.map((t) => (
                      <div key={t.id} className="p-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium truncate">{t.title}</div>
                          <div className="text-[var(--muted-foreground)] truncate">{t.route_label}</div>
                        </div>
                        <span className="font-mono font-semibold shrink-0">${t.total_cost_usd.toFixed(4)}</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="py-8 text-center text-[var(--muted-foreground)]">Loading spend analytics...</div>
              )}
            </div>
          )}
        </div>

        {tab === "general" && (
          <div className="px-5 py-3 border-t border-[var(--border)] flex items-center justify-between gap-2">
            <button onClick={onLogout} className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs text-[var(--muted-foreground)] hover:text-[var(--error)] hover:bg-[var(--secondary)]">
              Sign Out
            </button>
            <div className="flex items-center gap-2">
              <button onClick={onClose} className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs hover:bg-[var(--secondary)]">
                Cancel
              </button>
              <button onClick={save} disabled={saving} className="px-4 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] text-xs font-semibold hover:opacity-90">
                {saving ? "Saving..." : "Save Settings"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
