export type ModeId = "auto" | "local" | "fast" | "frontier" | "reasoning" | "image";

export interface Attachment {
  filename: string;
  kind: "image" | "document";
  media_url: string | null;
}

export interface User {
  id: string;
  username: string;
  role: string;
  user_profile?: string;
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
  compacted_summary: string;
  canvas_json: string;
  archived?: number;
  updated_at: string;
}

export interface ToolLog {
  name: string;
  summary: string;
  raw: string;
}

export interface Approval {
  type: string;
  command: string;
  status: "pending" | "approved" | "cancelled";
  output?: string;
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
  approval_json: string | null;
  undone: number;
  created_at: string;
}

export interface MemoryCard {
  id: string;
  category: string;
  content: string;
  project_id: string | null;
  confidence?: number;
}

export interface TokenBreakdown {
  system: number;
  memories: number;
  summary: number;
  recent: number;
}

export interface SystemStatus {
  credits: {
    configured: boolean;
    remaining_usd: number | null;
    total_credits?: number | null;
    total_usage?: number | null;
  };
  today_spend_usd: number;
  m4_mini: {
    online: boolean;
    latency_ms: number | null;
    model: string;
    available_models?: string[];
  };
  memory_count: number;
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

export interface TierConfig {
  label: string;
  primary: string;
  fallbacks: string[];
}

export interface AppSettings {
  openrouter_api_key_masked: string;
  github_token_masked: string;
  local_url: string;
  local_model: string;
  embed_model: string;
  bias: number;
  soft_task_cap_usd: number;
  tiers: Record<string, TierConfig>;
  image_director_enabled?: boolean;
  webhook_url?: string;
  smart_nudge_dismissed: boolean;
  last_catalog_sync: string | null;
}

export interface McpServer {
  id: string;
  name: string;
  url: string;
  api_key_masked: string;
  enabled: boolean;
  tool_count: number;
  tools: string[];
  last_error?: string | null;
}

export interface Snippet {
  command: string;
  label: string;
  prompt: string;
}

export interface Automation {
  id: string;
  name: string;
  prompt: string;
  mode: string;
  interval_hours: number;
  enabled: boolean;
  last_run_at: string | null;
  last_task_id: string | null;
}

export interface AgentProfile {
  id: string;
  name: string;
  description: string;
  mode: string;
  tool_group: string;
  system_prompt: string;
}
