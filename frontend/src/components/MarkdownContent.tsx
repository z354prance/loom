import { memo, useEffect, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import "katex/dist/katex.min.css";

function extractText(node: ReactNode): string {
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (node && typeof node === "object" && "props" in node) {
    return extractText((node as { props?: { children?: ReactNode } }).props?.children);
  }
  return "";
}

function buildMermaidHtml(diagram: string): string {
  const escaped = diagram.replace(/<\/script>/gi, "<\\/script>");
  return `<!doctype html><html><head><style>body{margin:0;padding:12px;background:#050505;color:#e5e5e5;display:flex;justify-content:center;font-family:sans-serif}</style><script type="module">import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';mermaid.initialize({startOnLoad:true,theme:'dark'});</script></head><body><pre class="mermaid">${escaped}</pre></body></html>`;
}

function buildSvgHtml(svg: string): string {
  return `<!doctype html><html><head><style>html,body{margin:0;padding:12px;background:#050505;display:flex;align-items:center;justify-content:center;min-height:100%;box-sizing:border-box}svg{max-width:100%;height:auto}</style></head><body>${svg}</body></html>`;
}

function buildHtmlPreview(code: string): string {
  if (/<!doctype|<html[\s>]/i.test(code)) return code;
  return `<!doctype html><html><head><style>html,body{margin:0;padding:14px;background:#050505;color:#e5e5e5;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-sizing:border-box}*{box-sizing:border-box}</style></head><body>${code}</body></html>`;
}

function CodeBlock({ className, children }: { className?: string; children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const langMatch = /language-([\w-]+)/.exec(className || "");
  const lang = langMatch ? langMatch[1] : "code";
  const langLower = lang.toLowerCase();
  const text = extractText(children).replace(/\n$/, "");
  const isMermaid = langLower === "mermaid";
  const isSvg = langLower === "svg";
  const isHtmlPreview = langLower === "html-preview" || langLower === "widget" || langLower === "chart";
  const isPreviewable = isMermaid || isSvg || isHtmlPreview;

  function copy() {
    navigator.clipboard?.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="my-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] overflow-hidden">
      <div className="px-3 py-1.5 border-b border-[var(--border)] bg-[var(--card)] flex items-center justify-between text-xs">
        <span className="font-mono text-[var(--muted-foreground)]">{lang}</span>
        <div className="flex items-center gap-1.5">
          {isPreviewable && (
            <button
              onClick={() => setShowRaw((v) => !v)}
              className="px-2 py-0.5 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] font-medium transition-colors"
            >
              {showRaw ? (isMermaid ? "Diagram" : "Preview") : "Code"}
            </button>
          )}
          <button
            onClick={copy}
            className="px-2 py-0.5 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] font-medium transition-colors"
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
      {isMermaid && !showRaw ? (
        <iframe title="Mermaid Diagram" srcDoc={buildMermaidHtml(text)} sandbox="allow-scripts" className="w-full h-64 bg-[#050505]" />
      ) : isSvg && !showRaw ? (
        <iframe title="SVG Preview" srcDoc={buildSvgHtml(text)} sandbox="" className="w-full h-64 bg-[#050505]" />
      ) : isHtmlPreview && !showRaw ? (
        <iframe title="Interactive Widget" srcDoc={buildHtmlPreview(text)} sandbox="allow-scripts" className="w-full h-80 bg-[#050505]" />
      ) : (
        <pre className="p-3 overflow-x-auto text-xs font-mono leading-relaxed">
          <code className={className}>{children}</code>
        </pre>
      )}
    </div>
  );
}

function InlineMediaImage({
  absPath,
  onOpenFile
}: {
  absPath: string;
  onOpenFile?: (path: string) => void;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setBlobUrl(null);
    setError(null);

    const url = `/api/fs/raw?path=${encodeURIComponent(absPath)}&inline_image=1`;
    fetch(url, { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) {
          let detail = `HTTP ${res.status}`;
          try {
            const j = await res.json();
            if (j?.detail) detail = String(j.detail);
          } catch {}
          throw new Error(detail);
        }
        const blob = await res.blob();
        createdUrl = URL.createObjectURL(blob);
        if (active) setBlobUrl(createdUrl);
      })
      .catch((err: any) => {
        if (active) setError(err?.message || "Failed to load image");
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [absPath]);

  if (error) {
    return (
      <div className="my-2 px-3 py-2 border border-rose-500/40 bg-rose-500/10 text-xs text-rose-300 space-y-0.5">
        <div className="font-semibold text-[11px]">image unavailable: {error}</div>
        <div className="font-mono text-[10px] text-rose-300/80 break-all">{absPath}</div>
      </div>
    );
  }

  if (!blobUrl) {
    return (
      <div className="my-2 px-3 py-2 border border-[#1f1f1f] bg-[#070707] text-[11px] text-[#525252] font-mono">
        loading image: {absPath}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onOpenFile?.(absPath)}
      className="block my-2.5 text-left"
      title={`Open ${absPath}`}
    >
      <img
        src={blobUrl}
        alt={absPath.split("/").pop() || "Image"}
        loading="lazy"
        className="rounded-xl border border-[var(--border)] max-h-[480px] w-auto object-contain bg-[var(--background)] hover:border-[var(--primary)]/50 transition-colors cursor-pointer"
      />
    </button>
  );
}

const ABS_PATH_RE = /(?<![A-Za-z0-9_/:])(\/(?:Users|home)\/[^\s"'`<>()[\],;]+)/g;

function preprocessMarkdown(md: string, enableFileLinks: boolean, isStreaming = false): string {
  // Split around fenced code blocks so we don't rewrite code snippets
  const parts = md.split(/(```[\s\S]*?```)/g);
  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part;

      // R1: Rewrite MEDIA:<abs_path> into inline media token (wait for newline while streaming)
      const mediaRe = isStreaming
        ? /MEDIA:(\/[^\s)'"`<>]+)(?=\r?\n)/gi
        : /MEDIA:(\/[^\s)'"`<>]+)/gi;
      let out = part.replace(
        mediaRe,
        (_, absPath: string) => `\n\n[__loom_media__](#loom-media:${encodeURIComponent(absPath)})\n\n`
      );

      if (enableFileLinks) {
        // R3: Auto-link bare /Users/... and /home/... paths outside existing markdown links or inline code
        const segments = out.split(/(`[^`]*`|\[[^\]]*\]\([^)]*\))/g);
        out = segments
          .map((seg, sIdx) => {
            if (sIdx % 2 === 1) return seg;
            return seg.replace(ABS_PATH_RE, (match) => {
              const cleaned = match.replace(/[.:!?]+$/, "");
              const trailing = match.slice(cleaned.length);
              return `[${cleaned}](#loom-file:${encodeURIComponent(cleaned)})${trailing}`;
            });
          })
          .join("");
      }

      return out;
    })
    .join("");
}

export const MarkdownContent = memo(function MarkdownContent({
  content,
  onOpenFile,
  isStreaming = false
}: {
  content: string;
  onOpenFile?: (absPath: string) => void;
  isStreaming?: boolean;
}) {
  const rendered = preprocessMarkdown(content, Boolean(onOpenFile), isStreaming);
  return (
    <div className="loom-md text-sm leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: false }]]}
        rehypePlugins={[rehypeHighlight, rehypeKatex]}
        components={{
          pre({ children }) {
            return <>{children}</>;
          },
          table({ children }) {
            return (
              <div className="my-2.5 overflow-x-auto">
                <table>{children}</table>
              </div>
            );
          },
          a({ href, children }) {
            if (href && href.startsWith("#loom-media:")) {
              const absPath = decodeURIComponent(href.slice("#loom-media:".length));
              return <InlineMediaImage absPath={absPath} onOpenFile={onOpenFile} />;
            }
            if (href && href.startsWith("#loom-file:") && onOpenFile) {
              const absPath = decodeURIComponent(href.slice("#loom-file:".length));
              return (
                <button
                  type="button"
                  onClick={() => onOpenFile(absPath)}
                  className="text-amber-300 underline decoration-amber-500/40 hover:decoration-amber-300 font-mono text-[0.92em] break-all text-left"
                  title={`Open ${absPath} in Loom`}
                >
                  {children}
                </button>
              );
            }
            return (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            );
          },
          img({ src, alt }) {
            if (!src) return null;
            return (
              <a href={src} target="_blank" rel="noreferrer" className="inline-block my-2.5">
                <img
                  src={src}
                  alt={alt || "Hermes Image"}
                  loading="lazy"
                  className="rounded-xl border border-[var(--border)] max-h-[480px] w-auto object-contain bg-[var(--background)] hover:border-[var(--primary)]/50 transition-colors"
                />
              </a>
            );
          },
          code({ className, children, ...props }) {
            const isBlock = Boolean(className) || String(children).includes("\n");
            if (isBlock) {
              return <CodeBlock className={className}>{children}</CodeBlock>;
            }
            const rawText = String(children).trim();
            if (onOpenFile && /^\/(?:Users|home)\/\S+$/.test(rawText)) {
              return (
                <button
                  type="button"
                  onClick={() => onOpenFile(rawText)}
                  className="px-1.5 py-0.5 rounded bg-[var(--secondary)] font-mono text-xs text-amber-300 underline decoration-amber-500/40 hover:decoration-amber-300 break-all"
                  title={`Open ${rawText} in Loom`}
                >
                  {rawText}
                </button>
              );
            }
            return (
              <code
                {...props}
                className="px-1.5 py-0.5 rounded bg-[var(--secondary)] font-mono text-xs text-[var(--foreground)]"
              >
                {children}
              </code>
            );
          }
        }}
      >
        {rendered}
      </ReactMarkdown>
    </div>
  );
});
