import { useState } from "react";
import { api } from "../api";
import { LoomLogo } from "./Logo";

interface Props {
  needsSetup: boolean;
  onSuccess: () => void;
}

export function AuthScreen({ needsSetup, onSuccess }: Props) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (needsSetup) {
        await api.setupAdmin(username, password);
      } else {
        await api.login(username, password);
      }
      onSuccess();
    } catch (err: any) {
      setError(err.message || "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="h-full w-full flex items-center justify-center p-4 ambient-glow">
      <form onSubmit={handleSubmit} className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--card)] bevel-panel p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[var(--primary)]/15 border border-[var(--primary)]/30 flex items-center justify-center">
            <LoomLogo size={18} />
          </div>
          <div>
            <h1 className="text-sm font-semibold">Loom</h1>
            <p className="text-xs text-[var(--muted-foreground)]">
              {needsSetup ? "Create your admin account" : "Sign in to your harness"}
            </p>
          </div>
        </div>

        <div className="space-y-3 text-xs">
          <div className="space-y-1">
            <label className="text-[var(--muted-foreground)] font-medium">Username</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:outline-none focus:border-[var(--primary)]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[var(--muted-foreground)] font-medium">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={needsSetup ? "At least 6 characters" : "••••••••"}
              required
              className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:outline-none focus:border-[var(--primary)]"
            />
          </div>
        </div>

        {error && <div className="text-xs text-[var(--error)]">{error}</div>}

        <button
          type="submit"
          disabled={loading}
          className="w-full py-2.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] text-xs font-semibold hover:opacity-90 disabled:opacity-50"
        >
          {loading ? "Working..." : needsSetup ? "Create Admin & Launch" : "Sign In"}
        </button>
      </form>
    </div>
  );
}
