import { memo, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";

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
  return `<!doctype html><html><head><style>body{margin:0;padding:12px;background:#0d0f13;color:#e5e7eb;display:flex;justify-content:center;font-family:sans-serif}</style><script type="module">import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';mermaid.initialize({startOnLoad:true,theme:'dark'});</script></head><body><pre class="mermaid">${escaped}</pre></body></html>`;
}

function CodeBlock({ className, children }: { className?: string; children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const langMatch = /language-([\w-]+)/.exec(className || "");
  const lang = langMatch ? langMatch[1] : "code";
  const text = extractText(children).replace(/\n$/, "");
  const isMermaid = lang.toLowerCase() === "mermaid";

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
          {isMermaid && (
            <button
              onClick={() => setShowRaw((v) => !v)}
              className="px-2 py-0.5 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] font-medium transition-colors"
            >
              {showRaw ? "Diagram" : "Code"}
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
        <iframe title="Mermaid Diagram" srcDoc={buildMermaidHtml(text)} sandbox="allow-scripts" className="w-full h-64 bg-[#0d0f13]" />
      ) : (
        <pre className="p-3 overflow-x-auto text-xs font-mono leading-relaxed">
          <code className={className}>{children}</code>
        </pre>
      )}
    </div>
  );
}

function transformHermesMedia(md: string): string {
  return md.replace(
    /MEDIA:\/(?:opt\/data|Users\/[^/\s]+\/\.hermes|home\/[^/\s]+\/\.hermes)\/([^\s)'"`]+?\.(?:png|jpe?g|webp|gif|svg))/gi,
    (_, relPath: string) => {
      const encoded = relPath
        .split("/")
        .filter(Boolean)
        .map((seg) => encodeURIComponent(seg))
        .join("/");
      return `\n\n![Hermes Image](/api/hermes-media/${encoded})\n\n`;
    }
  );
}

export const MarkdownContent = memo(function MarkdownContent({ content }: { content: string }) {
  const rendered = transformHermesMedia(content);
  return (
    <div className="loom-md text-sm leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          pre({ children }) {
            return <>{children}</>;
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
