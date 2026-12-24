# 反应正文 v3：单文档 + 反应级条件

> 记录 2026-12-08 这一轮「反应正文 / 数据上传 / 详情页」改造。
> 重点：正文从「小节数组」变成「一个反应一份 Word 式文档」；条件从旧小节上提到 reaction 表。
>
> 后续（2026-12）：条件已改为按需条目 + reaction_condition 子表，见 [reaction-conditions-v4.md](../reaction-conditions-v4.md)。本文中“条件在 reaction 表”的部分仅描述 v3 当时的状态。

## 1. 这轮改了什么

- 一个反应只保留 **一份 Tiptap/ProseMirror 文档**，不再有 reactionSection 容器，也不再限制固定 sectionType。
- 正文用 **H2 / H3 / H4 标题** 自由组织；H1 是页面上的反应名。
- 反应条件（温度、压力、时间、浓度、溶剂、微波、酸碱性、水含量）全部收进 reaction 表，成为反应级元数据。
- 参考文献不再单独成节，而是挂在每个 reactionScheme 节点上，跟着反应式走。
- 数据上传页顺序调整为：**反应元数据（含条件） → SMARTS → 反应正文**。
- 正文编辑器补齐 Word 式排版：字体、字号、颜色、对齐、行距、首行缩进、列表、引用、上下标。
- 反应式改成扁平 Viewer：常驻 1px 灰色边框，悬浮出现 Kekule 自带编辑按钮，不再使用自定义卡片/弹窗。
- 详情页增加右侧目录，按 H2/H3 自动生成并高亮当前标题。
- 交互补齐：灰色底纹白色文字选中、Tab 首行缩进、Shift+Tab 取消、工具栏滚动冻结、第一块是反应式时自动补空段落。

## 2. 数据结构（重点）

### 2.1 总体关系

    Reaction
     ├─ content       Json?      v3 单文档（Tiptap JSON）
     ├─ contentText   String?    纯文本投影，供搜索 / 摘要 / RAG
     ├─ schemaVersion Int        3
     ├─ temperature / pressure / duration / concentration
     ├─ solvent / microwave / acidityBasicity / hydro
     ├─ sections      ReactionSection[]   ← 旧表保留，仅作历史数据和 fallback
     └─ patterns / tags / reviews

reaction_section、section_reaction、section_description 三张旧表**没有删除**：

- 迁移后不再作为正文和条件的读取主路径；
- 旧数据、回滚、兼容读取仍然可用；
- 新代码读取时优先 reaction.content，缺失才 fallback 到旧 sections。

### 2.2 reaction 表新增/变化

文件：backend/prisma/schema/reactions.prisma

    model Reaction {
      // ...
      content       Json?
      contentText   String?
      /// 1 = 旧分段数组；2 = 单文档（小节容器）；3 = 单文档（标题控制）
      schemaVersion Int @default(3)

      /// v3 起从 reaction_section 上提到反应级
      temperature     String?
      pressure        String?
      duration        String?
      concentration   String?
      solvent         String?
      microwave       String?
      acidityBasicity String?
      hydro           String?
    }

约定：

- 条件字段为 null 表示「未设置」；API 统一用 "-" 表示未设置，写库时再转回 null。
- schemaVersion = 3 表示正文按本文档的结构解析。
- contentText 是纯文本投影，不参与前端渲染，只用于搜索、列表摘要、RAG。

### 2.3 v3 文档结构

根节点固定是：

    {
      "type": "doc",
      "content": []
    }

doc.content 中允许的块级节点：

| 节点 | 说明 |
|---|---|
| paragraph | 正文段落 |
| heading | 标题，attrs.level 为 2 / 3 / 4 |
| bulletList / orderedList | 列表 |
| blockquote | 引用 |
| reactionScheme | 反应式（atom 节点） |

一个完整示例：

    {
      "type": "doc",
      "content": [
        {
          "type": "paragraph",
          "attrs": { "textIndent": null, "textAlign": "justify" },
          "content": [{ "type": "text", "text": "这里是正文开头。" }]
        },
        {
          "type": "heading",
          "attrs": { "level": 2 },
          "content": [{ "type": "text", "text": "概述" }]
        },
        {
          "type": "reactionScheme",
          "attrs": {
            "schemeId": "scheme_xxx",
            "kekule": "{...Kekule JSON 字符串...}",
            "caption": "",
            "references": [
              {
                "book": "陆涛第九版《有机化学》",
                "page": "214",
                "note": ""
              }
            ],
            "width": "full"
          }
        },
        {
          "type": "paragraph",
          "attrs": { "textIndent": "2em", "textAlign": "justify", "lineHeight": "1.5" },
          "content": [{ "type": "text", "text": "需要首行缩进的段落。" }]
        }
      ]
    }

### 2.4 reactionScheme 节点

| attr | 类型 | 说明 |
|---|---|---|
| schemeId | string | 稳定 id；旧数据没有时迁移生成 |
| kekule | string | Kekule 导出的 JSON 字符串 |
| caption | string | 图注，可为空 |
| references | { book, page, note }[] | 该反应式的参考文献；book 可为空，仅记页码 |
| width | string | 目前固定 full，预留宽度控制 |

要点：

- 反应式是 **atom**，内部结构不可直接编辑；
- 阅读态交给 Kekule.Viewer，悬浮出现 Edit...，编辑完成后通过 editingDone 回写 kekule；
- 图注 / 参考文献统一渲染在 Viewer 下方：**居中、小五 9pt、灰色、宋体/TNR**；
- 参考文献不再有独立正文节点，也不再有独立“参考文献”小节。

### 2.5 行内 marks

支持：

- bold、italic、underline、strike
- subscript、superscript
- textStyle，其 attrs 可带：
  - fontFamily：黑体 / 宋体 / Times New Roman
  - fontSize：三号 16pt / 四号 14pt / 小四 12pt / 五号 10.5pt
  - color：十六进制颜色

### 2.6 段落属性

| attr | 取值 | 默认 |
|---|---|---|
| textIndent | "2em" / "0" / null | null（不缩进） |
| textAlign | left / center / right / justify | CSS 默认 |
| lineHeight | "1.0" / "1.15" / "1.5" / "2.0" / null | null（1.5） |

- 正文默认**不缩进**；
- 工具栏按钮或 Tab 给当前段落/标题设置 2em；
- Shift+Tab 设为 0；
- 标题默认不缩进，但也可以手动加。

### 2.7 H1 与标题层级

- H1 不放在 Tiptap 文档里，而是页面标题，绑定 reaction.name；
- 正文从 H2 开始；
- H2 / H3 / H4 是文档节点，可以自由增删、改文字；
- 详情页目录只收集 H2/H3（collectHeadings），不包含 H1。

### 2.8 条件枚举

CONDITION_FIELDS 固定为 8 个字段：

| 字段 | 可选值 |
|---|---|
| temperature | - / 高温 / 加热 / 室温 / 低温 |
| pressure | - / 高压 / 低压 |
| duration | - / 短时间反应 / 长时间反应 |
| concentration | - / 高浓度 / 低浓度 / 痕量 |
| solvent | - / 无 / 非极性溶剂 / 极性质子溶剂 / 极性非质子溶剂 |
| microwave | - / 微波 |
| acidityBasicity | - / 强酸 / 酸 / 弱酸 / 中性 / 弱碱性 / 碱性 / 强碱性 / Lewis酸 / Lewis碱 |
| hydro | - / 水 / 无水 |

这些条件只属于反应，不属于某张反应式，也不属于正文段落。

## 3. 迁移策略

脚本：backend/scripts/migrate-reactions-to-doc.ts

### 3.1 输入来源

按优先级：

1. 已有 v3 content：保留；
2. 已有 v2 content：v2ToV3Doc 转成 v3；
3. 没有 content、只有旧 sections：legacySectionsToDoc 组装。

### 3.2 旧小节 → v3 标题

- 按 sectionType **归并所有同名小节**（保留首次出现顺序），不再只合并连续小节；
- "通式与概述" 标题映射为 "概述"；
- 如果整篇只有一个通用小节，则不生成标题，直接正文；
- 其他类型（机理 / 实例 / 应用等）变成 H2 标题；
- 同一小节内的反应式按原顺序保留；
- 参考文献按**原小节**归属到该小节的反应式上，不把一个组的参考文献复制给所有反应式。

### 3.3 条件合并

- 每个字段取第一个非 "-" 的值；
- 多个小节取值不一致时记录冲突；
- 写入 reaction 表的 8 个条件字段；
- 冲突报告保留在迁移输出的 JSON 中。

本地开发库结果：

- 94 / 94 条反应升级为 v3；
- 158 个旧小节；
- 189 张反应式；
- 校验失败 0；
- 9 条反应存在条件冲突，共 14 个字段；
- 冲突清单：reaction-condition-conflicts-v3.csv（仓库根目录）。

### 3.4 回滚/备份

迁移前本地备份：

- chemistry_before_reaction_doc_20261206_162941.dump.gz
- chemistry_before_doc_v3_20261208_100219.dump.gz

旧 sections 没有删除，仍可作为回滚/兜底数据。

## 4. 读写接口变化

### 4.1 写入（DataUp）

主要文件：

- frontend/src/dashboard/DataUp/DataUp.tsx
- frontend/src/dashboard/DataUp/ReactionMetaData.tsx
- frontend/src/dashboard/DataUp/ReactionConditions.tsx
- frontend/types/dataup-shema.ts
- backend/src/routes/reactions.ts

请求中的 meta.conditions 是 8 个字符串字段：

    {
      "meta": {
        "name": "反应名",
        "mechanismType": "...",
        "form": "...",
        "tags": "tag1,tag2",
        "conditions": {
          "temperature": "加热",
          "pressure": "-",
          "duration": "-",
          "concentration": "-",
          "solvent": "极性非质子溶剂",
          "microwave": "-",
          "acidityBasicity": "-",
          "hydro": "-"
        }
      },
      "content": { "type": "doc", "content": [] },
      "schemaVersion": 3
    }

后端：

- resolveConditions()：优先 meta.conditions，兼容旧 sections；
- conditionColumns()："-" → null；
- schemaVersion: 3；
- contentText 由 v3 文档生成，供搜索/RAG。

### 4.2 读取（详情 / 审核 / 列表）

- 详情：backend/src/routes/reactdic.ts
  - 返回 v3 content；
  - 返回本地化后的 conditions；
  - 旧 sections 仍可能返回，供 fallback，但前端不再渲染 section 卡片。
- 审核：backend/src/routes/review.ts
  - fullData.meta.conditions；
  - v3 content；
  - 旧 reactionSections 保留给旧数据兜底。
- 列表：backend/src/routes/list.ts
  - schemaVersion: 3。

## 5. 前端交互变化

### 5.1 数据上传页

顺序固定为：

1. 反应元数据（名称、类型、形式、标签、8 个条件）
2. SMARTS 反应模式
3. 反应正文（一个 Card，内部是 Word 页面）

正文编辑器：

- 工具栏：撤销/重做、段落样式、字体、字号、颜色、粗斜下划线、删除线、上下标、对齐、行距、首行缩进、列表、引用、插入反应式、清除格式；
- 工具栏 sticky top-0，长文档滚动到顶部后冻结；
- 正文页面宽度跟随容器（不再固定 820px）；
- 反应式 Viewer 常驻 1px 灰色边框；
- 第一块是反应式时，自动补一个空段落，前面可以直接写文字。

### 5.2 详情页

- H1：反应名，黑体三号居中；
- H2：宋体四号加粗居中；
- H3：宋体小四加粗顶格；
- 正文：宋体小四、1.5 倍行距、两端对齐；
- 右侧目录：H2/H3 自动生成，滚动高亮；
- 标题下方显示反应条件 chips；
- 图注/参考文献：居中、小五 9pt、灰色、宋体/TNR；
- 正文页面为白色卡片，宽度跟随内容列。

### 5.3 审核页

- 标题/标签下方显示条件 chips；
- 使用同一套 v3 正文渲染和排版；
- 旧审核数据没有 meta.conditions 时按 "-" 兜底。

### 5.4 本轮交互修复

- **选中样式**：全局 ::selection 改为灰底 #6b7280 + 白字；
- **Tab 首行缩进**：顶层段落/标题 Tab → 2em，Shift+Tab → 0；
- **工具栏冻结**：根因是 body / [data-slot="sidebar-inset"] 的 overflow-y: auto 让 sticky 被限制在内部滚动容器；已改为 html 滚动，body / sidebar-inset 为 visible；
- **首块反应式**：ensureLeadingParagraph + 插入时补空段落；
- **空反应式提交**：pruneEmptySchemes 在提交前移除未绘制的占位反应式。

## 6. 排版规范

| 级别 | 字体 | 字号 | 样式 |
|---|---|---|---|
| H1（页面标题） | 黑体 | 三号 16pt | 居中 |
| H2 | 宋体 | 四号 14pt | 加粗、居中 |
| H3 | 宋体 | 小四 12pt | 加粗、左对齐、无缩进 |
| 正文 | 宋体 | 小四 12pt | 1.5 倍行距、两端对齐、默认不缩进 |
| 图注/参考 | 宋体/TNR | 小五 9pt | 灰色、居中 |

- 英文字体始终 Times New Roman；
- 只允许黑体 / 宋体 / Times New Roman 三种中英文字体；
- 字号工具栏：三号 / 四号 / 小四 / 五号。

## 7. 验证记录

已执行：

    cd backend && npx tsc --noEmit
    cd frontend && npx tsc --noEmit
    cd frontend && npx next build

均已通过。

浏览器实测：

- H1 21.33px 黑体居中；H2 18.67px 宋体加粗居中；正文 16px/24px、两端对齐；
- 正文默认 text-indent: 0；
- 工具栏缩进按钮：0 → 2em → 0；
- Tab → 32px，Shift+Tab → 0；
- 选中样式：rgb(107,114,128) 背景 + 白字；
- 图注 12px（9pt）、灰色、居中、TNR/宋体；
- Viewer 边框 1px；
- 第一块为反应式时，编辑器自动出现空段落，输入文字后位于反应式之前；
- 长文档滚动 1500 / 3000px 时，工具栏 top 保持 0；
- 详情页目录链接、滚动高亮正常。

## 8. 生产部署

请使用[服务器更新指南](../../deploy/README.md)。当前生产迁移由 `deploy/upgrade.sh` 调用 `deploy/migrate-db.sh`，统一执行正文 v3、条件 v4 和旧云草稿回填。上文记录的 v3 脚本仅供了解历史迁移过程，请勿在生产库单独跑旧脚本或使用 `--force`。

## 9. 已知说明 / 后续可选项

- H1 目前固定为页面标题样式，绑定 reaction.name，在“反应名称”里修改；H2–H4 可在编辑器工具栏改。
- 点击 Viewer 的 Edit... 打开的是 Kekule 自带编辑器（弹层），不是自定义卡片/弹窗；如果后续想换成完全原地的 Composer，可以再做。
- 旧 reaction_section 条件字段仍在表中，但 UI 和 v3 文档不再使用。
- 字体依赖系统字体：Windows 下 SimSun/SimHei 效果最好；macOS/Linux 会走 Songti/Heiti/Noto 回退。若要求打印级一致，后续可加 Webfont 或 PDF 导出。
- flushSync 在极少数 Tiptap 事务中仍可能打印 React 警告，不影响功能。

## 10. 文件索引

### 后端

- backend/prisma/schema/reactions.prisma — reaction 条件字段、schemaVersion
- backend/lib/reaction-doc.ts — v3 类型、转换、校验、条件合并
- backend/scripts/migrate-reactions-to-doc.ts — v3 迁移脚本
- backend/src/routes/reactions.ts — 写入条件 / v3 content
- backend/src/routes/reactdic.ts — 详情、搜索、条件本地化
- backend/src/routes/review.ts — 审核数据
- backend/src/routes/list.ts — 列表 schemaVersion
- backend/lib/i18n.ts — 标题/条件英文映射

### 前端

- frontend/types/reaction-doc.ts — v3 文档类型、转换、leading paragraph、prune
- frontend/types/dataup-shema.ts — meta.conditions
- frontend/src/dashboard/DataUp/DataUp.tsx — 上传页顺序、正文 Card
- frontend/src/dashboard/DataUp/ReactionMetaData.tsx — 条件区域
- frontend/src/dashboard/DataUp/ReactionConditions.tsx — 8 个条件选择
- frontend/components/reaction-editor/ReactionDocumentEditor.tsx — 编辑器/工具栏/只读渲染
- frontend/components/reaction-editor/paragraph-format.ts — 首行缩进
- frontend/components/reaction-editor/reaction-scheme-node.ts — reactionScheme 节点
- frontend/components/reaction-editor/ReactionSchemeView.tsx — Viewer、图注、参考、边框
- frontend/components/kekule-react/viewer.tsx — Kekule Viewer 封装
- frontend/src/dashboard/ReactDic/Detail/MainContent.tsx — 正文 + 目录布局
- frontend/src/dashboard/ReactDic/Detail/ReactionToc.tsx — 右侧目录
- frontend/src/dashboard/ReactDic/Detail/Header.tsx — H1 / tags / 条件 chips
- frontend/src/dashboard/review/reviewDetail.tsx — 审核正文与条件
- frontend/app/globals.css — 排版、选中、滚动容器、sticky 修复

### 数据/迁移产物

- reaction-condition-conflicts-v3.csv — 9 条反应 / 14 个字段冲突
- chemistry_before_doc_v3_20261208_100219.dump.gz
- chemistry_before_reaction_doc_20261206_162941.dump.gz

---

最后更新：2026-12-08
