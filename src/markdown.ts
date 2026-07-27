/**
 * A small Markdown renderer.
 *
 * Deliberately not a dependency: the drawer shows agent output — plans,
 * critiques, post-mortems — which is headings, lists, code and emphasis. That
 * is a couple of dozen lines, and this repo's install story depends on staying
 * at one runtime dependency.
 *
 * It escapes first and formats second, so nothing in an agent's output can
 * inject markup.
 */
import { escape } from "./theme.ts";

/** Inline formatting, applied to already-escaped text. */
function inline(text: string): string {
  return text
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/(^|[\s(])_([^_\n]+)_/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2" rel="noreferrer">$1</a>');
}

export function markdownToHtml(source: string): string {
  const out: string[] = [];
  const lines = escape(source).split("\n");

  let inCode = false;
  let listKind: "ul" | "ol" | undefined;
  let paragraph: string[] = [];

  const closeParagraph = () => {
    if (paragraph.length > 0) {
      out.push(`<p>${inline(paragraph.join(" "))}</p>`);
      paragraph = [];
    }
  };
  const closeList = () => {
    if (listKind) {
      out.push(`</${listKind}>`);
      listKind = undefined;
    }
  };
  const closeAll = () => {
    closeParagraph();
    closeList();
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      closeAll();
      out.push(inCode ? "</code></pre>" : `<pre><code>`);
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      out.push(line);
      continue;
    }

    if (line.trim() === "") {
      closeAll();
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      closeAll();
      const level = Math.min(heading[1]?.length ?? 1, 6);
      out.push(`<h${level}>${inline(heading[2] ?? "")}</h${level}>`);
      continue;
    }

    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) {
      closeAll();
      out.push("<hr>");
      continue;
    }

    if (/^\s*&gt;\s?/.test(line)) {
      closeAll();
      out.push(`<blockquote>${inline(line.replace(/^\s*&gt;\s?/, ""))}</blockquote>`);
      continue;
    }

    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      closeParagraph();
      const kind = bullet ? "ul" : "ol";
      if (listKind !== kind) {
        closeList();
        out.push(`<${kind}>`);
        listKind = kind;
      }
      out.push(`<li>${inline((bullet ?? numbered)?.[1] ?? "")}</li>`);
      continue;
    }

    closeList();
    paragraph.push(line.trim());
  }

  if (inCode) out.push("</code></pre>");
  closeAll();
  return out.join("\n");
}
