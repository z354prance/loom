import type {
  AppSettings,
  Attachment,
  FsFileMeta,
  HindsightBank,
  HindsightMemoryItem,
  Message,
  ObsidianFileContent,
  ObsidianFileItem,
  Project,
  SessionArtifact,
  Snippet,
  SpendAnalytics,
  SystemStatus,
  Task
} from "./types";

async function req<T>(url: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    credentials: "include",
    headers: {
      "X-Requested-With": "Loom",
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

async function _consumeSse(
  res: Response,
  onEvent: (ev: { type: string; [key: string]: any }) => void
) {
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
  analytics: () => req<SpendAnalytics>("/api/analytics"),

  listSnippets: () => req<Snippet[]>("/api/snippets"),
  saveSnippet: (command: string, label: string, prompt: string) =>
    req<Snippet>("/api/snippets", { method: "POST", body: JSON.stringify({ command, label, prompt }) }),
  deleteSnippet: (command: string) =>
    req<{ ok: boolean }>(`/api/snippets/${encodeURIComponent(command)}`, { method: "DELETE" }),

  exportBackup: () => req<any>("/api/backup/export"),
  importBackup: (payload: Record<string, unknown>) =>
    req<{ ok: boolean }>("/api/backup/import", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  testWebhook: () => req<{ ok: boolean; detail: string }>("/api/webhook/test", { method: "POST" }),

  listProjects: () => req<Project[]>("/api/projects"),
  createProject: (name: string, repo_url = "") =>
    req<Project>("/api/projects", { method: "POST", body: JSON.stringify({ name, repo_url }) }),
  deleteProject: (projectId: string) =>
    req<{ ok: boolean }>(`/api/projects/${projectId}`, { method: "DELETE" }),
  updateProjectMemory: (projectId: string, shared_memory: string) =>
    req<{ ok: boolean; id: string; shared_memory: string }>(
      `/api/projects/${projectId}/memory`,
      { method: "PUT", body: JSON.stringify({ shared_memory }) }
    ),
  compactTask: (taskId: string, save_to_project = false) =>
    req<{
      ok: boolean;
      summary: string;
      before_tokens: number;
      after_tokens: number;
      task: Task;
      project_memory?: string;
    }>(`/api/tasks/${taskId}/compact`, {
      method: "POST",
      body: JSON.stringify({ save_to_project })
    }),

  listTasks: () => req<Task[]>("/api/tasks"),
  createTask: (title = "New Task", project_id: string | null = null) =>
    req<Task>("/api/tasks", { method: "POST", body: JSON.stringify({ title, project_id }) }),
  updateTask: (taskId: string, patch: { archived?: boolean; title?: string; project_id?: string | null }) =>
    req<Task>(`/api/tasks/${taskId}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteTask: (taskId: string) =>
    req<{ ok: boolean }>(`/api/tasks/${taskId}`, { method: "DELETE" }),
  getTaskDetail: (taskId: string) =>
    req<{ task: Task; messages: Message[]; running?: boolean }>(`/api/tasks/${taskId}`),
  setTaskPreview: (taskId: string, payload: { url?: string; port?: number }) =>
    req<Task>(`/api/tasks/${taskId}/preview`, {
      method: "PUT",
      body: JSON.stringify(payload)
    }),
  clearTaskPreview: (taskId: string) =>
    req<Task>(`/api/tasks/${taskId}/preview`, { method: "DELETE" }),
  sendMessage: (taskId: string, prompt: string, model = "", attachments: Attachment[] = []) =>
    req<any>(`/api/tasks/${taskId}/messages`, {
      method: "POST",
      body: JSON.stringify({ prompt, model, attachments })
    }),
  streamMessage: async (
    taskId: string,
    prompt: string,
    model: string,
    attachments: Attachment[],
    onEvent: (ev: { type: string; [key: string]: any }) => void,
    signal?: AbortSignal
  ) => {
    const res = await fetch(`/api/tasks/${taskId}/stream`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "X-Requested-With": "Loom" },
      body: JSON.stringify({ prompt, model, attachments }),
      signal
    });
    await _consumeSse(res, onEvent);
  },
  editMessageStream: async (
    taskId: string,
    messageId: string,
    prompt: string,
    onEvent: (ev: { type: string; [key: string]: any }) => void,
    signal?: AbortSignal
  ) => {
    const res = await fetch(`/api/tasks/${taskId}/messages/${encodeURIComponent(messageId)}/edit`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "X-Requested-With": "Loom" },
      body: JSON.stringify({ prompt }),
      signal
    });
    await _consumeSse(res, onEvent);
  },
  regenerateMessageStream: async (
    taskId: string,
    messageId: string,
    onEvent: (ev: { type: string; [key: string]: any }) => void,
    signal?: AbortSignal
  ) => {
    const res = await fetch(`/api/tasks/${taskId}/messages/${encodeURIComponent(messageId)}/regenerate`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "X-Requested-With": "Loom" },
      body: JSON.stringify({}),
      signal
    });
    await _consumeSse(res, onEvent);
  },
  forkTask: (taskId: string, messageId: string) =>
    req<Task>(`/api/tasks/${taskId}/messages/${encodeURIComponent(messageId)}/fork`, {
      method: "POST"
    }),
  attachStream: async (
    taskId: string,
    onEvent: (ev: { type: string; [key: string]: any }) => void,
    signal?: AbortSignal
  ) => {
    const res = await fetch(`/api/tasks/${taskId}/stream/attach`, {
      method: "GET",
      credentials: "include",
      signal
    });
    await _consumeSse(res, onEvent);
  },
  stopTask: (taskId: string) =>
    req<{ ok: boolean; stopped: boolean }>(`/api/tasks/${taskId}/stop`, {
      method: "POST"
    }),
  respondApproval: (
    taskId: string,
    payload: {
      run_id: string;
      request_id: string;
      execution_generation: number | string;
      choice: string;
    }
  ) =>
    req<{ run_id: string; request_id: string; choice: string; resolved: boolean }>(
      `/api/tasks/${taskId}/approval`,
      { method: "POST", body: JSON.stringify(payload) }
    ),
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

  listObsidianFiles: (q = "") =>
    req<{ vault_path: string; vault_name: string; exists: boolean; files: ObsidianFileItem[] }>(
      `/api/obsidian/files${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`
    ),
  readObsidianFile: (path: string) =>
    req<ObsidianFileContent>(`/api/obsidian/file?path=${encodeURIComponent(path)}`),
  saveObsidianFile: (path: string, content: string) =>
    req<{ ok: boolean; path: string; size: number; modified_at: string }>("/api/obsidian/file", {
      method: "PUT",
      body: JSON.stringify({ path, content })
    }),

  listHindsightBanks: () =>
    req<{ online: boolean; banks: HindsightBank[] }>("/api/hindsight/banks"),
  listHindsightMemories: (params: {
    bank: string;
    q?: string;
    type?: string;
    limit?: number;
    offset?: number;
  }) => {
    const qs = new URLSearchParams();
    qs.set("bank", params.bank || "personal");
    if (params.q?.trim()) qs.set("q", params.q.trim());
    if (params.type && params.type !== "all") qs.set("type", params.type);
    if (params.limit != null) qs.set("limit", String(params.limit));
    if (params.offset != null) qs.set("offset", String(params.offset));
    return req<{ bank: string; items: HindsightMemoryItem[]; total: number | null }>(
      `/api/hindsight/memories?${qs.toString()}`
    );
  },
  recallHindsight: (bank: string, query: string) =>
    req<{ bank: string; query: string; items: HindsightMemoryItem[] }>("/api/hindsight/recall", {
      method: "POST",
      body: JSON.stringify({ bank, query })
    }),
  retainHindsight: (bank: string, content: string, context = "loom-manual") =>
    req<{ ok: boolean; bank: string; response: any }>("/api/hindsight/retain", {
      method: "POST",
      body: JSON.stringify({ bank, content, context })
    }),
  deleteHindsightMemory: (bank: string, memoryId: string) =>
    req<{ ok: boolean; id: string }>(
      `/api/hindsight/memories/${encodeURIComponent(memoryId)}?bank=${encodeURIComponent(bank)}`,
      { method: "DELETE" }
    ),

  getFsMeta: (path: string) =>
    req<FsFileMeta>(`/api/fs/meta?path=${encodeURIComponent(path)}`),
  listTaskArtifacts: (taskId: string) =>
    req<SessionArtifact[]>(`/api/tasks/${encodeURIComponent(taskId)}/artifacts`),
  getArtifactMeta: (artifactId: string) =>
    req<SessionArtifact>(`/api/artifacts/${encodeURIComponent(artifactId)}`)
};
