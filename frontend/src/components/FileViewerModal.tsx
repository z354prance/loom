import { useEffect, useState } from "react";
import { api } from "../api";
import type { ArtifactViewerKind, FsDirEntry, SessionArtifact } from "../types";
import { MarkdownContent } from "./MarkdownContent";

export type ViewerTarget =
  | { type: "path"; path: string }
  | { type: "artifact"; artifact: SessionArtifact };

interface Props {
  target: ViewerTarget | null;
  onOpenPath: (path: string) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function FileViewerModal({ target, onOpenPath, onClose, onToast }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [contentType, setContentType] = useState("");
  const [viewerKind, setViewerKind] = useState<ArtifactViewerKind>("download");
  const [sizeBytes, setSizeBytes] = useState(0);
  const [rawUrl, setRawUrl] = useState("");
  const [text, setText] = useState<string | null>(null);
  const [entries, setEntries] = useState<FsDirEntry[]>([]);
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [showSource, setShowSource] = useState(false);

  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    setText(null);
    setEntries([]);
    setParentPath(null);
    setTruncated(false);
    setShowSource(false);

    if (target.type === "path") {
      setTitle(target.path.split("/").pop() || target.path);
      setSubtitle(target.path);
      api
        .getFsMeta(target.path)
        .then((meta) => {
          if (cancelled) return;
          setTitle(meta.name);
          setSubtitle(meta.path);
          setContentType(meta.content_type);
          setViewerKind(meta.viewer_kind);
          setSizeBytes(meta.size_bytes);
          setRawUrl(meta.raw_url);
          setText(meta.text ?? null);
          setEntries(meta.entries ?? []);
          setParentPath(meta.parent_path ?? null);
          setTruncated(Boolean(meta.truncated));
        })
        .catch((err: any) => {
          if (cancelled) return;
          setError(err.message || "Unable to open file");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else {
      const a = target.artifact;
      setTitle(a.title);
      setSubtitle(a.source_path || `session artifact · ${a.id.slice(0, 8)}`);
      api
        .getArtifactMeta(a.id)
        .then((meta) => {
          if (cancelled) return;
          setTitle(meta.title);
          setSubtitle(meta.source_path || `session artifact · ${meta.id.slice(0, 8)}`);
          setContentType(meta.content_type);
          setViewerKind(meta.viewer_kind);
          setSizeBytes(meta.size_bytes);
          setRawUrl(meta.raw_url);
          setText(meta.text ?? null);
        })
        .catch((err: any) => {
          if (cancelled) return;
          setError(err.message || "Unable to open artifact");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target, onClose]);

  if (!target) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl h-[88vh] bg-[#050505] border border-[#1f1f1f] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-3 sm:px-4 py-2 border-b border-[#1f1f1f] flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-amber-400 font-semibold truncate">{title}</span>
              {!loading && !error && (
                <span className="px-1.5 py-0.5 border border-[#1f1f1f] text-[10px] text-[#737373] uppercase shrink-0">
                  {viewerKind}
                </span>
              )}
              {!loading && !error && sizeBytes > 0 && (
                <span className="text-[10px] text-[#525252] tabular-nums shrink-0">
                  {formatBytes(sizeBytes)}
                </span>
              )}
            </div>
            <div className="text-[10px] text-[#525252] truncate font-mono">{subtitle}</div>
          </div>

          <div className="flex items-center gap-2 shrink-0 text-[11px]">
            {!loading && !error && viewerKind === "html" && (
              <button
                onClick={() => setShowSource((v) => !v)}
                className="px-2 py-0.5 border border-[#1f1f1f] text-[#a3a3a3] hover:text-white"
              >
                {showSource ? "preview" : "source"}
              </button>
            )}
            {!loading && !error && text !== null && (
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(text);
                  onToast("Copied contents");
                }}
                className="px-2 py-0.5 border border-[#1f1f1f] text-[#a3a3a3] hover:text-white"
              >
                copy
              </button>
            )}
            {!loading && !error && rawUrl && (
              <a
                href={rawUrl}
                target="_blank"
                rel="noreferrer"
                className="px-2 py-0.5 border border-[#1f1f1f] text-[#a3a3a3] hover:text-white"
              >
                download
              </a>
            )}
            <button onClick={onClose} className="text-[#737373] hover:text-white">
              [esc]
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-auto bg-[#000000]">
          {loading && (
            <div className="p-6 text-xs text-[#525252]">loading file...</div>
          )}

          {!loading && error && (
            <div className="p-6">
              <div className="p-4 border border-rose-500/40 bg-rose-500/10 text-xs text-rose-300 space-y-1.5">
                <div className="font-semibold uppercase tracking-wider text-[11px]">
                  cannot open file
                </div>
                <div>{error}</div>
                <div className="text-[11px] text-rose-300/70 font-mono break-all pt-1">
                  {subtitle}
                </div>
              </div>
            </div>
          )}

          {!loading && !error && viewerKind === "image" && (
            <div className="w-full h-full flex items-center justify-center p-4">
              <img
                src={rawUrl}
                alt={title}
                className="max-w-full max-h-full object-contain border border-[#1f1f1f] bg-[#050505]"
              />
            </div>
          )}

          {!loading && !error && viewerKind === "pdf" && (
            <iframe
              src={rawUrl}
              title={title}
              className="w-full h-full border-0 bg-[#111111]"
            />
          )}

          {!loading && !error && viewerKind === "html" && (
            showSource ? (
              <pre className="p-4 text-xs font-mono text-[#e5e5e5] whitespace-pre-wrap break-words leading-relaxed">
                {text ?? ""}
              </pre>
            ) : (
              <iframe
                srcDoc={text ?? ""}
                title={title}
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                className="w-full h-full border-0 bg-white"
              />
            )
          )}

          {!loading && !error && viewerKind === "markdown" && (
            <div className="p-4 sm:p-6 max-w-3xl text-xs leading-relaxed text-[#e5e5e5]">
              <MarkdownContent content={text ?? ""} onOpenFile={onOpenPath} />
            </div>
          )}

          {!loading && !error && viewerKind === "text" && (
            <pre className="p-4 text-xs font-mono text-[#e5e5e5] whitespace-pre-wrap break-words leading-relaxed">
              {text ?? ""}
            </pre>
          )}

          {!loading && !error && viewerKind === "directory" && (
            <div className="divide-y divide-[#141414] text-xs font-mono">
              {parentPath && (
                <button
                  type="button"
                  onClick={() => onOpenPath(parentPath)}
                  className="w-full text-left px-4 py-2.5 text-[#9ca3af] hover:bg-white/[0.04] hover:text-amber-300 flex items-center gap-2 transition-colors"
                >
                  <span>↑</span>
                  <span>parent folder</span>
                </button>
              )}
              {entries.length === 0 ? (
                <div className="p-6 text-[#8a8a8a]">
                  Folder is empty (or contains only hidden/restricted files).
                </div>
              ) : (
                entries.map((e) => (
                  <button
                    key={e.path}
                    type="button"
                    onClick={() => onOpenPath(e.path)}
                    className="w-full text-left px-4 py-2 hover:bg-white/[0.04] flex items-center justify-between gap-3 transition-colors"
                  >
                    <span className={`truncate min-w-0 ${e.is_dir ? "text-amber-300" : "text-[#e5e5e5]"}`}>
                      {e.is_dir ? `${e.name}/` : e.name}
                    </span>
                    <span className="shrink-0 text-[11px] text-[#9ca3af] tabular-nums">
                      {e.is_dir ? "[dir]" : formatBytes(e.size_bytes)}
                    </span>
                  </button>
                ))
              )}
              {truncated && (
                <div className="px-4 py-2 text-[11px] text-[#8a8a8a]">
                  Showing first 200 entries.
                </div>
              )}
            </div>
          )}

          {!loading && !error && viewerKind === "download" && (
            <div className="h-full flex flex-col items-center justify-center p-6 text-center space-y-3 text-xs">
              <div className="text-[#a3a3a3]">
                No inline preview for <span className="font-mono text-[#e5e5e5]">{contentType || "binary file"}</span>
              </div>
              <div className="text-[11px] text-[#525252]">{formatBytes(sizeBytes)}</div>
              <a
                href={rawUrl}
                className="px-3 py-1.5 border border-amber-500/60 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
              >
                [download file]
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
