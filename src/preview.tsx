import Markdown from "react-markdown";
import gfm from "remark-gfm";
import type { Task } from "./generated";
import type { Editor } from "./ui";
export default function Preview({ draft, edit }: Editor<Task>) {
  return (
    <div className="markdown">
      <Markdown
        remarkPlugins={[gfm]}
        skipHtml
        components={{
          img: ({ alt }) => <span>{alt}</span>,
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
          li: ({ node, children }) => (
            <li
              onClick={(e) => {
                if (
                  !(e.target instanceof HTMLInputElement) ||
                  !node?.position ||
                  node.position.start.offset === undefined
                )
                  return;
                e.stopPropagation();
                const offset = node.position.start.offset;
                edit({
                  ...draft,
                  notes:
                    draft.notes.slice(0, offset) +
                    draft.notes
                      .slice(offset)
                      .replace(/\[([ xX])\]/, (_, tick) =>
                        tick === " " ? "[x]" : "[ ]",
                      ),
                });
              }}
            >
              {children}
            </li>
          ),
          input: ({ checked }) => (
            <input type="checkbox" checked={checked} readOnly />
          ),
        }}
      >
        {draft.notes || "No notes yet."}
      </Markdown>
    </div>
  );
}
