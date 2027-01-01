export interface Attachment {
  filename: string;
  kind: "image" | "document";
  media_url: string | null;
}

export interface User {
  id: string;
  username: string;
  role: string;
}

export interface Project {
  id: string;
  name: string;
  repo_url: string;
  workspace_path: string;
  branch: string;
  shared_memory?: string;
}

export interface Task {
  id: string;
  project_id: string | null;
  title: string;
  workspace_path: string;
  total_cost_usd: number;
  route_label: string;
  compacted_summary?: string;
  compacted_up_to_idx?: number;
  canvas_json: string;
  preview_url?: string;
  archived?: number;
  updated_at: string;
}

export interface ToolLog {
  name: string;
  summary: string;
  raw: string;
  duration_s?: number;
}

export interface LiveToolCall {
  id: string;
  name: string;
  args: string;
  done: boolean;
  duration_s?: number;
}

export interface Message {
  id: string;
  task_id: string;
  role: "user" | "assistant";
  content: string;
  model_used: string;
  cost_usd: number;
  cached_pct: number;
  tool_logs_json: string;
  undone: number;
  created_at: string;
}

export interface SystemStatus {
  credits: {
    configured: boolean;
    remaining_usd: number | null;
    total_credits?: number | null;
    total_usage?: number | null;
  };
  today_spend_usd: number;
  hermes: {
    online: boolean;
    latency_ms: number | null;
    models: string[];
    default_model: string;
    approvals_supported?: boolean;
    error?: string;
  };
  m4_mini: {
    online: boolean;
    latency_ms: number | null;
    model: string;
    available_models?: string[];
  };
  hindsight?: {
    online: boolean;
    latency_ms: number | null;
  };
  obsidian?: {
    exists: boolean;
    note_count: number;
    vault_name: string;
  };
  running_task_ids?: string[];
  running_count?: number;
}

export interface SpendAnalytics {
  last_7_days: {
    date: string;
    spend_usd: number;
    calls: number;
    cached_tokens: number;
    prompt_tokens: number;
  }[];
  totals: {
    total_spend_usd: number;
    total_calls: number;
    local_free_turns: number;
    avg_cache_pct: number;
    total_cached_tokens: number;
  };
  top_tasks: {
    id: string;
    title: string;
    total_cost_usd: number;
    route_label: string;
  }[];
}

export interface AppSettings {
  openrouter_api_key_masked: string;
  hermes_api_key_masked: string;
  hermes_url: string;
  hermes_default_model: string;
  hindsight_api_url?: string;
  obsidian_url: string;
  obsidian_vault_path?: string;
  artifact_extra_roots?: string[];
  local_url: string;
  local_model: string;
  soft_task_cap_usd: number;
  webhook_url?: string;
  last_catalog_sync: string | null;
}

export interface Snippet {
  command: string;
  label: string;
  prompt: string;
}

export interface ObsidianFileItem {
  path: string;
  name: string;
  folder: string;
  ext: string;
  size: number;
  modified_at: string;
  editable: boolean;
  snippet?: string;
}

export interface ObsidianFileContent {
  path: string;
  name: string;
  content: string;
  size: number;
  modified_at: string;
}

export interface HindsightBank {
  id: string;
  name: string;
}

export interface HindsightMemoryItem {
  id: string;
  text?: string;
  content?: string;
  fact_type?: string;
  type?: string;
  state?: string;
  context?: string;
  entities?: (string | { name?: string; text?: string })[];
  occurred_at?: string;
  created_at?: string;
  updated_at?: string;
  edited_at?: string;
}

export type ArtifactViewerKind = "markdown" | "text" | "image" | "pdf" | "html" | "download" | "directory";

export interface FsDirEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size_bytes: number;
  modified_at?: string;
}

export interface FsFileMeta {
  path: string;
  name: string;
  content_type: string;
  viewer_kind: ArtifactViewerKind;
  size_bytes: number;
  modified_at?: string;
  raw_url: string;
  text?: string | null;
  parent_path?: string | null;
  entries?: FsDirEntry[];
  truncated?: boolean;
}

export interface SessionArtifact {
  id: string;
  task_id: string;
  title: string;
  content_type: string;
  viewer_kind: ArtifactViewerKind;
  source_path: string;
  size_bytes: number;
  created_at: string;
  raw_url: string;
  name?: string;
  text?: string | null;
}

export interface PendingApproval {
  run_id: string;
  request_id: string;
  execution_generation: number | string;
  command: string;
  description: string;
  choices: string[];
  timeout_s?: number;
  expires_at?: string;
  deadline_at?: number;
}
