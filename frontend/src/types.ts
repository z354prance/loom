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
    error?: string;
  };
  m4_mini: {
    online: boolean;
    latency_ms: number | null;
    model: string;
    available_models?: string[];
  };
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
  hindsight_url: string;
  obsidian_url: string;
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
