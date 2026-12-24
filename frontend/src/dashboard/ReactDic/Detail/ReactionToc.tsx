"use client";

import { useEffect, useMemo, useState } from "react";
import { ListTree } from "lucide-react";
import { collectHeadings, type ReactionDoc } from "@/types/reaction-doc";

export default function ReactionToc({ doc }: { doc: ReactionDoc }) {
  const headings = useMemo(() => collectHeadings(doc), [doc]);
  const [active, setActive] = useState<number | null>(headings[0]?.index ?? null);

  useEffect(() => {
    if (headings.length === 0) return;
    setActive(headings[0]?.index ?? null);

    let frame = 0;

    const updateActive = () => {
      frame = 0;
      let current = headings[0]?.index ?? null;
      for (const heading of headings) {
        const element = document.getElementById("heading-" + heading.index);
        if (element && element.getBoundingClientRect().top <= 120) {
          current = heading.index;
        }
      }
      setActive(current);
    };

    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(updateActive);
    };

    updateActive();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);

    // ReactionContent 里的 Tiptap 是异步挂载的；标题 DOM 出现后再校准一次。
    const mutation = new MutationObserver(schedule);
    mutation.observe(document.body, { childList: true, subtree: true });

    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      mutation.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [headings]);

  if (headings.length === 0) return null;

  return (
    <nav className="sticky top-24 hidden max-h-[calc(100vh-8rem)] overflow-y-auto border-l pl-4 lg:block">
      <div className="mb-3 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
        <ListTree className="h-3.5 w-3.5" />
        目录
      </div>
      <ul className="space-y-1.5">
        {headings.map((heading) => (
          <li key={heading.index}>
            <a
              href={"#heading-" + heading.index}
              onClick={(event) => {
                event.preventDefault();
                document
                  .getElementById("heading-" + heading.index)
                  ?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
              className={
                "block truncate text-sm leading-snug transition-colors " +
                (heading.level === 3 ? "pl-3 " : "") +
                (active === heading.index
                  ? "font-medium text-primary"
                  : "text-muted-foreground hover:text-foreground")
              }
              title={heading.text || "未命名标题"}
            >
              {heading.text || "未命名标题"}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
