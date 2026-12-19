import type {
  AgentProfile,
  AppSettings,
  Attachment,
  Automation,
  McpServer,
  MemoryCard,
  Project,
  Snippet,
  SpendAnalytics,
  SystemStatus,
  Task
} from "./types";

async function req<T>(url: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    credentials: "include",
    headers: {
      ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(options.headers || {})
    },
    ...options
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

export const api = {
  authStatus: () => req<{ needs_setup: boolean; authenticated: boolean; user: any }>("/api/auth/status"),
  setupAdmin: (username: string, password: string) =>
    req<{ ok: boolean; user: any }>("/api/auth/setup", { method: "POST", body: JSON.stringify({ username, password }) }),
  login: (username: string, password: string) =>
    req<{ ok: boolean; user: any }>("/api/auth/login", { method: "POST", body: JSON.stringify({ username, password }) }),
  logout: () => req<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  listUsers: () => req<{ id: string; username: string; role: string; created_at: string }[]>("/api/auth/users"),
  createUser: (username: string, password: string, role = "user") =>
    req<{ id: string; username: string; role: string }>("/api/auth/users", {
      method: "POST",
      body: JSON.stringify({ username, password, role })
    }),
  deleteUser: (id: string) => req<{ ok: boolean }>(`/api/auth/users/${id}`, { method: "DELETE" }),

  status: () => req<SystemStatus>("/api/status"),
  getSettings: () => req<AppSettings>("/api/settings"),
  saveSettings: (patch: Record<string, unknown>) =>
    req<{ ok: boolean }>("/api/settings", { method: "PUT", body: JSON.stringify(patch) }),
  syncCatalog: () => req<{ synced_count: number; synced_at: string }>("/api/catalog/sync", { method: "POST" }),
  listCatalog: (q = "") =>
    req<{ id: string; name: string; prompt_price: number }[]>(`/api/catalog?q=${encodeURIComponent(q)}`),
  catalogRecommendations: () =>
    req<{
      recommendations: { tier: string; label: string; current: string; suggested: string; reason: string }[];
    }>("/api/catalog/recommendations"),
  analytics: () => req<SpendAnalytics>("/api/analytics"),
  listMcpServers: () => req<McpServer[]>("/api/mcp/servers"),
  addMcpServer: (name: string, url: string, api_key = "") =>
    req<McpServer>("/api/mcp/servers", { method: "POST", body: JSON.stringify({ name, url, api_key }) }),
  syncMcpServer: (id: string) => req<McpServer>(`/api/mcp/servers/${id}/sync`, { method: "POST" }),
  toggleMcpServer: (id: string, enabled: boolean) =>
    req<McpServer>(`/api/mcp/servers/${id}`, { method: "PATCH", body: JSON.stringify({ enabled }) }),
  deleteMcpServer: (id: string) => req<{ ok: boolean }>(`/api/mcp/servers/${id}`, { method: "DELETE" }),

  listSnippets: () => req<Snippet[]>("/api/snippets"),
  saveSnippet: (command: string, label: string, prompt: string) =>
    req<Snippet>("/api/snippets", { method: "POST", body: JSON.stringify({ command, label, prompt }) }),
  deleteSnippet: (command: string) =>
    req<{ ok: boolean }>(`/api/snippets/${encodeURIComponent(command)}`, { method: "DELETE" }),

  listAutomations: () => req<Automation[]>("/api/automations"),
  createAutomation: (name: string, prompt: string, mode = "auto", interval_hours = 24) =>
    req<Automation>("/api/automations", {
      method: "POST",
      body: JSON.stringify({ name, prompt, mode, interval_hours })
    }),
  toggleAutomation: (id: string, enabled: boolean) =>
    req<Automation>(`/api/automations/${id}`, { method: "PATCH", body: JSON.stringify({ enabled }) }),
  runAutomationNow: (id: string) => req<{ ok: boolean; task_id: string }>(`/api/automations/${id}/run`, { method: "POST" }),
  deleteAutomation: (id: string) => req<{ ok: boolean }>(`/api/automations/${id}`, { method: "DELETE" }),

  exportBackup: () => req<any>("/api/backup/export"),
  importBackup: (payload: Record<string, unknown>) =>
    req<{ ok: boolean; imported_memories: number }>("/api/backup/import", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  testWebhook: () => req<{ ok: boolean; detail: string }>("/api/webhook/test", { method: "POST" }),

  listAgents: () => req<AgentProfile[]>("/api/agents"),
  saveAgent: (payload: Partial<AgentProfile> & { name: string }) =>
    req<AgentProfile>("/api/agents", { method: "POST", body: JSON.stringify(payload) }),
  deleteAgent: (id: string) => req<{ ok: boolean }>(`/api/agents/${id}`, { method: "DELETE" }),

  listProjects: () => req<Project[]>("/api/projects"),
  createProject: (name: string, repo_url = "") =>
    req<Project>("/api/projects", { method: "POST", body: JSON.stringify({ name, repo_url }) }),
  updateProject: (projectId: string, patch: { shared_memory: string }) =>
    req<Project>(`/api/projects/${projectId}`, { method: "PATCH", body: JSON.stringify(patch) }),
  syncProjectMemory: (projectId: string) =>
    req<Project>(`/api/projects/${projectId}/sync-memory`, { method: "POST" }),
  deleteProject: (projectId: string) =>
    req<{ ok: boolean }>(`/api/projects/${projectId}`, { method: "DELETE" }),

  listTasks: () => req<Task[]>("/api/tasks"),
  createTask: (title = "New Task", project_id: string | null = null) =>
    req<Task>("/api/tasks", { method: "POST", body: JSON.stringify({ title, project_id }) }),
  updateTask: (taskId: string, patch: { archived?: boolean; title?: string; project_id?: string | null }) =>
    req<Task>(`/api/tasks/${taskId}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteTask: (taskId: string) =>
    req<{ ok: boolean }>(`/api/tasks/${taskId}`, { method: "DELETE" }),
  getTaskDetail: (taskId: string) =>
    req<{ task: Task; messages: any[]; xray: { tokens: any; memories: MemoryCard[]; summary: string } }>(`/api/tasks/${taskId}`),
  sendMessage: (taskId: string, prompt: string, mode: string, attachments: Attachment[] = [], agentId = "general") =>
    req<any>(`/api/tasks/${taskId}/messages`, {
      method: "POST",
      body: JSON.stringify({ prompt, mode, attachments, agent_id: agentId })
    }),
  streamMessage: async (
    taskId: string,
    prompt: string,
    mode: string,
    attachments: Attachment[],
    onEvent: (ev: { type: string; [key: string]: any }) => void,
    signal?: AbortSignal,
    agentId = "general"
  ) => {
    const res = await fetch(`/api/tasks/${taskId}/stream`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, mode, attachments, agent_id: agentId }),
      signal
    });
    if (!res.ok || !res.body) {
      throw new Error(`Stream failed (HTTP ${res.status})`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;
        try {
          onEvent(JSON.parse(raw));
        } catch {}
      }
    }
  },
  escalateMessage: (taskId: string, msgId: string) =>
    req<any>(`/api/tasks/${taskId}/messages/${msgId}/escalate`, { method: "POST" }),
  undoMessage: (taskId: string, msgId: string) =>
    req<{ ok: boolean }>(`/api/tasks/${taskId}/messages/${msgId}/undo`, { method: "POST" }),
  forkMessage: (taskId: string, msgId: string) =>
    req<Task>(`/api/tasks/${taskId}/messages/${msgId}/fork`, { method: "POST" }),
  resolveApproval: (taskId: string, msgId: string, approve: boolean) =>
    req<{ ok: boolean }>(`/api/tasks/${taskId}/messages/${msgId}/approval`, {
      method: "POST",
      body: JSON.stringify({ approve })
    }),
  compactTask: (taskId: string) => req<any>(`/api/tasks/${taskId}/compact`, { method: "POST" }),
  updateSummary: (taskId: string, summary: string) =>
    req<{ ok: boolean }>(`/api/tasks/${taskId}/summary`, { method: "PUT", body: JSON.stringify({ summary }) }),
  uploadFile: (taskId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return req<{ ok: boolean; filename: string; kind: "image" | "document"; media_url: string | null }>(
      `/api/tasks/${taskId}/upload`,
      { method: "POST", body: fd }
    );
  },
  listTaskFiles: (taskId: string) =>
    req<{ path: string; size: number }[]>(`/api/tasks/${taskId}/files`),
  readTaskFile: (taskId: string, path: string) =>
    req<{ path: string; content: string }>(`/api/tasks/${taskId}/file?path=${encodeURIComponent(path)}`),
  getTaskGit: (taskId: string) =>
    req<{
      is_repo: boolean;
      branch: string;
      branches: string[];
      dirty_files: string[];
      recent_commits: { sha: string; message: string; when: string }[];
      diff: string;
    }>(`/api/tasks/${taskId}/git`),
  gitCommit: (taskId: string, message: string) =>
    req<{ ok: boolean; output: string }>(`/api/tasks/${taskId}/git/commit`, {
      method: "POST",
      body: JSON.stringify({ message })
    }),
  gitCheckout: (taskId: string, branch: string, create = false) =>
    req<{ ok: boolean; output: string }>(`/api/tasks/${taskId}/git/checkout`, {
      method: "POST",
      body: JSON.stringify({ branch, create })
    }),
  searchChats: (q: string) =>
    req<{ task_id: string; task_title: string; snippet: string; created_at: string }[]>(
      `/api/search?q=${encodeURIComponent(q)}`
    ),

  listMemories: () => req<MemoryCard[]>("/api/memories"),
  createMemory: (category: string, content: string, project_id: string | null = null) =>
    req<MemoryCard>("/api/memories", { method: "POST", body: JSON.stringify({ category, content, project_id }) }),
  updateMemory: (id: string, category: string, content: string) =>
    req<{ ok: boolean }>(`/api/memories/${id}`, { method: "PATCH", body: JSON.stringify({ category, content }) }),
  deleteMemory: (id: string) => req<{ ok: boolean }>(`/api/memories/${id}`, { method: "DELETE" }),
  getProfile: () => req<{ user_profile: string }>("/api/profile"),
  updateProfile: (user_profile: string) =>
    req<{ ok: boolean }>("/api/profile", { method: "PUT", body: JSON.stringify({ user_profile }) })
};
