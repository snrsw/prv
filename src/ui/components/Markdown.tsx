import { useContext, useEffect, useMemo, useRef } from "react";
import DOMPurify from "dompurify";
import { LineRefContext, lineRefFromLink, linkifyLineRefs } from "../lineRefs";
import { markdownToHtml } from "../markdown";
import { renderMermaidBlocks } from "../mermaid";

/**
 * Render Markdown to sanitized HTML. Sanitization guards against scripts and
 * event handlers reaching the DOM — the source can be file content, an agent
 * reply, or a review finding, none of which are trusted markup.
 *
 * `className` is appended to `markdown-body`; pass a modifier when the block
 * needs tighter spacing than the standalone file view (see `.chat-markdown`).
 * `mermaid` turns ```mermaid code blocks into diagrams after the HTML lands;
 * it is opt-in because streaming chat text would re-render them every frame.
 * `lineRefs` turns code locations such as `src/app.ts:42` that name a file in
 * the diff into links that jump to that line (see lineRefs.ts); it is opt-in
 * for agent text, and does nothing outside App's LineRefContext.
 */
export function Markdown({
  source,
  className,
  mermaid = false,
  lineRefs = false,
}: {
  source: string;
  className?: string;
  mermaid?: boolean;
  lineRefs?: boolean;
}) {
  // One object per html string: React rewrites innerHTML whenever it receives a
  // new `__html` object, which would wipe the diagrams mermaid swapped in.
  const inner = useMemo(() => ({ __html: DOMPurify.sanitize(markdownToHtml(source)) }), [source]);
  const ref = useRef<HTMLDivElement>(null);
  const refs = useContext(LineRefContext);
  const linkIndex = lineRefs ? (refs?.index ?? null) : null;

  // Before the mermaid effect, so its async swap finds the links in place.
  useEffect(() => {
    const root = ref.current;
    if (!root || !linkIndex) return;
    linkifyLineRefs(root, linkIndex);
  }, [inner, linkIndex]);

  useEffect(() => {
    const root = ref.current;
    if (!mermaid || !root) return;
    let current = true;
    void renderMermaidBlocks(root, () => current);
    return () => {
      current = false;
    };
  }, [inner, mermaid]);

  return (
    <div
      ref={ref}
      className={className === undefined ? "markdown-body" : `markdown-body ${className}`}
      onClick={
        linkIndex
          ? (e) => {
              const target = lineRefFromLink(e.target as Element);
              if (!target || !refs) return;
              e.preventDefault();
              refs.reveal(target);
            }
          : undefined
      }
      // Sanitized via DOMPurify in the useMemo above before injection.
      dangerouslySetInnerHTML={inner}
    />
  );
}
