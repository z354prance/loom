import { memo, useState, type ReactNode } from "react";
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

function transformHermesMedia(md: string): string {
  const withHermes = md.replace(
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
  return withHermes.replace(
    /MEDIA:\/(?:Users\/[^/\s]+\/Obsidian\/vault|home\/[^/\s]+\/Obsidian\/vault)\/([^\s)'"`]+?\.(?:png|jpe?g|webp|gif|svg))/gi,
    (_, relPath: string) => {
      const encoded = relPath
        .split("/")
        .filter(Boolean)
        .map((seg) => encodeURIComponent(seg))
        .join("/");
      return `\n\n![Vault Image](/api/obsidian/media/${encoded})\n\n`;
    }
  );
}

export const MarkdownContent = memo(function MarkdownContent({ content }: { content: string }) {
  const rendered = transformHermesMedia(content);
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
