"use client";

import { ReactionContent } from "@/components/reaction-editor/ReactionDocumentEditor";
import { collectHeadings, normalizeReactionDoc } from "@/types/reaction-doc";
import ReactionToc from "./ReactionToc";

interface MainContentProps {
  reaction: any;
}

/**
 * 反应详情正文：左边是一篇 Word 式文档，右边是标题目录。
 * 后端优先返回 v3 content；老数据用 sections 兜底组装。
 */
export default function MainContent({ reaction }: MainContentProps) {
  const doc = normalizeReactionDoc(reaction?.content, reaction?.sections);
  const hasToc = collectHeadings(doc).length > 0;

  return (
    <div
      className={
        hasToc
          ? "mx-auto grid w-full max-w-6xl grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_220px]"
          : "mx-auto w-full max-w-6xl"
      }
    >
      <div className="min-w-0">
        <ReactionContent doc={doc} />
      </div>
      {hasToc && <ReactionToc doc={doc} />}
    </div>
  );
}
