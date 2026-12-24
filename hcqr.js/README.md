# hcqr.js

独立的 React 小分子与反应式编辑器。使用内置的 Kekule.js 1.0.5.26072300 管理文档、绘制、选区、撤销和预览。工具栏直接使用 Ketcher 原版图标及模板，按原版的分组、尺寸、菜单和交互重新接入 Kekule。开发和运行均无需 Chemistry 项目或后端服务。

## 独立运行

推荐使用 Node.js 22.12+ 或 24。在 hcqr.js 源码根目录执行以下命令。

~~~sh
npm ci
npm run dev
~~~

打开终端显示的本地地址，在地址末尾加 `?preview` 可同时查看和编辑下方的 Viewer。示例页通过 `window.editor.current` 暴露当前 ComposerRef，便于在控制台调试。业务组件通过 React ref 调用。

~~~sh
npm run build:demo
npm run preview
~~~

可将 `example-dist/` 的内容部署到任意静态站点目录。站点资源使用相对路径，需要通过 HTTP(S) 打开。模板库和 Indigo 独立分包，默认不请求这两份资源。网页版在浏览器内工作，请及时下载 KCJ，刷新页面会清空未保存内容。

## 安装

适用于 React 18.2 或 19。在源码目录执行 `npm pack`，将生成的 tgz 复制到应用的 vendor 目录，在应用根目录运行以下命令。

~~~sh
npm install ./vendor/hcqr.js-1.0.0-beta.8.tgz
~~~

在应用入口引入一次样式。Next.js 可放在根布局。

~~~tsx
"use client";

import {useRef, useState} from "react";
import {Composer, Viewer, RenderThemeProvider, type ComposerRef} from "hcqr.js";
import "hcqr.js/style.css";

export function Scheme(){
  const editor=useRef<ComposerRef>(null);
  const [value,setValue]=useState("");
  return <RenderThemeProvider storageKey="hcqr-render-v1">
    <div style={{height:500}}>
      <Composer ref={editor} value={value} onChange={setValue}/>
    </div>
    <Viewer autoSize value={value} enableEdit onChange={setValue}/>
  </RenderThemeProvider>;
}
~~~

## 反应与电子转移箭头

展开左侧的“反应箭头与符号”。可选择普通、可逆、共振、逆合成四种反应箭头，以及单电子、双电子和成键电子转移。快捷键 A 选择普通反应箭头。单击画布放置，拖动可指定长度和方向。

Composer 和 Viewer 在默认和论文主题下共用箭头画法。共振箭头两端为实心三角，逆合成箭头的尖端对齐 KCJ 终点。弧线保留原来的控制点和吸附目标。切换到 Kekule 原版主题可核对原图。用高级工具设置了自定义箭头尺寸的旧图沿用原生几何。

## 绘制主题

点击编辑器右上角齿轮旁的小三角切换主题。齿轮本身打开原生高级工具。可用 `<Viewer theme="kekule" value={value}/>` 或 `<Composer theme="publication"/>` 固定某个实例的主题。

| theme | 默认画法 |
| --- | --- |
| `ketcher` | 默认主题。按元素上色，显示末端碳和相应氢数，按实际标签边界裁切化学键。 |
| `kekule` | 原版 Kekule 的标签、化学键、箭头和比例，便于与旧文档核对。 |
| `publication` | 黑白骨架式，缩细键线和箭头。文档中单独指定的颜色仍保留。 |

`RenderThemeProvider` 统一子组件的主题，可选 `defaultTheme` 和 `storageKey`。省略 `storageKey` 时只在内存中保存。只需要提供上下文的页面可从 `hcqr.js/theme` 引入它。未使用 Provider 时，每个编辑器独立切换。传入固定主题的组件不参与切换。

Composer 和 Viewer 共享每个主题的参考键长、线宽、字体和缩放基准。标签页或弹窗重新显示时，绘图器会自动应用所选主题。尺寸不足时 Viewer 会自动缩小并居中。主题仅调整绘制，不转换坐标或写入 KCJ。元素标签使用内核的氢数与富文本，末端氢方向按 Ketcher 规则处理。多邻接原子的避让、显式键长比例、特殊连接和箭头锚点保留 Kekule 的算法。渲染适配依赖内置版本的实例方法，升级内核时应重跑浏览器和旧文档回归。

## Composer 和 Viewer 清晰度

Composer 和 Viewer 会按屏幕像素比重新绘制原生画布，图形层和交互层使用相同的比例。一般尺寸下，普通屏和 1.25 到 2 倍屏使用 2 倍采样，超过 2 倍的屏幕使用 3 倍采样。改变采样率不会修改 KCJ 或工具栏里的缩放百分比。

两个组件都支持 `pixelRatio` 属性。Composer 按可视区域和滚动余量分配结构、操作和选区三层画布。Viewer 使用白色背景。可通过 `<Viewer value={value} pixelRatio={1} />` 使用原生单倍采样，适合大量缩略图或旧版像素对照。也可指定 `2` 或 `3`。自动和手动模式都会限制额外采样，每层按 8,388,608 像素、最长边 8192 像素计算上限，最低保留原尺寸。大幅反应式缩进小卡片时，仍可用全屏和缩放查看细节。

## 字体和字号

顶部工具栏显示当前作用范围、字体、字号和还原按钮。宽度不足 1020 像素时点击 **Aa** 展开。

- 选择框选工具，点击原子、结构简式或文字块，再修改字体或字号。框选多个对象可一起修改。仅选中化学键时调整键端原子的标签。
- 在框选模式下点击空白处，显示“全图默认”。此时设置文档默认字体和字号，已经单独设置过的对象保留自己的格式。
- 选择文字工具后，在“新文字”状态预设后续文字格式，或在输入过程中更改当前文字块的格式。新文字提交后，可以一步撤销。已提交的格式会随 KCJ 保存。
- 从下拉菜单选择字号，或输入 4 到 144 之间的数值并按 Enter，最多两位小数。按 Esc 取消本次输入。还原按钮清除当前范围的字体和字号覆盖，恢复继承。
- 字号表示所选主题在 100% 缩放时的 CSS 像素数。切换到使用另一种参考键长的主题时，字号会随比例换算。字体由浏览器调用本机安装的字库，缺少所选字体时使用备选字体。

## R 基、文字和选区

- 点击右侧 **R 基** 选择 R1 至 R32，点空白位置放置或点已有原子替换。切回框选工具后，双击编号可以修改。面板下方保留任意原子 *。编号使用 Kekule 的 RGroup（SubGroup）保存，支持 KCJ 和单分子 MOL 中的 RGP、RGROUPS 编号。当前工具处理带编号的占位基团，未实现 R 基可选片段枚举和组合规则。
- 点击左侧 **文字** 再点画布，或双击已有文字，打开富文本编辑窗。选择部分文字可单独设置字体、字号、加粗、斜体、上下标。Ω 打开特殊符号。Enter 换行，Ctrl 或 ⌘ + Enter 应用，Esc 取消。每次应用形成一次画布操作。
- 新文字使用原生 TextBlock，纯文本保存在 text，分段格式保存在 info.hcqrText。旧文档中的 _ketcherRuns 仍可读取。其他软件如果仅读取 text，会显示纯文本。文字编辑依赖 Lexical，首次打开弹窗时加载。
- 默认和论文主题依据相邻键的角度收短偏置双键，环内短线避开顶点。Kekule 原版主题保留原始画法。悬浮和选中时，浅绿描边或绿色底衬位于原子与键下方。

## 绘制和保存

- 左侧点击主按钮激活工具。点击右下角三角、长按或用方向键展开横向菜单。右键画布可操作选区。下方固定显示 8 个快捷环和结构模板库。模板库内有 276 个模板，支持分类、英文名搜索、缩略图预览和放置。
- 右侧点选元素，再点空白处放置或点原子替换。周期表支持单元素、列表和排除列表。可用元素取自内置 Kekule 的数据表。
- 按 1、2、3 选择单键、双键、三键，4 和 5 选择楔形键。T 轮换常用环，Shift+T 打开模板库。A 画反应箭头，Q 放置结构简式。按 Esc 返回框选。完整键位见工具栏帮助。
- 点击保存按钮直接下载 KCJ。保存和复制按钮的下拉菜单还提供 MOL、SMILES。后两者只包含分子结构，不能保留反应布局、箭头、反应条件和文本。
- 在框选模式下双击原子、化学键或已有结构简式，或选中单个对象后点对象属性。原子的显式氢数留空表示按价态推算，填 0 表示明确没有附加氢。常用键可直接切换键型和楔形方向。其他对象可通过原生高级工具编辑。
- 点击顶部 H₂O 后点画布，输入 CH3CH2OH 或 AlCl3。能解析为结构的简式会保留隐藏的连接表。仅有组成的分子式无法用于结构检索。修改独立简式时保留位置和对象 ID，可一步撤销。
- 右上角可切换对象属性与原生高级工具。高级工具使用同一个 Composer，可访问内核的完整工具栏和文件对话框。原生控件沿用原版样式和语言。
- 打开文件或粘贴 KCJ、MOL、RXN、SMILES。下载按钮保存 KCJ。初次导入 SMILES 和异步导出 SMILES 时，按需加载本地 Indigo Worker。使用 CSP 的站点需允许该 Worker 的 blob URL 和 WebAssembly。
- 原生弹出控件挂载在 document.body 下。宿主弹窗应允许 Kekule 弹出层接收焦点和点击。Chemistry 的反应式弹窗已有示例。
- Viewer 使用真实的 Kekule ChemWidget.Viewer。旧 HC 文档加载时校正历史坐标、电子标记和富文本。部分旧 Ketcher 专属样式在 Kekule 中没有对应图形，预览以原生符号为准。

## API

Composer 的 value 支持字符串和 KCJ 对象。onChange 默认回传 KCJ，可通过 exportFormat 选择 json、molblock 或 smiles。onMolBlocksChange 返回按连通分量拆分的 MOL。初始化失败和导入失败通过 onError 通知。

| ComposerRef 方法 | 用途 |
| --- | --- |
| getComposer / getEditor / getChemObj | 访问原生实例或当前文档 |
| setMolecule / createEmptyMolecule | 异步载入或清空，不触发业务写回 |
| getKCJ | 读取完整文档，未编辑时保留输入的原始 KCJ 字符串 |
| flush | 在关闭对话框前等待载入并立即提交编辑，返回 KCJ，无变更返回 null |
| getMolfile / getMolBlocks / getSmiles | 异步导出全图、分片或 SMILES，空画布返回 null 或空数组 |
| getSnapshot | 为 SMARTS 提供原子、键、选区及临时映射的片段生成方法 |
| highlightAtoms | 按 MOL 原子顺序高亮，索引从零开始 |

同步 exportToSmiles 只读取当前画布最近的异步 SMILES 结果。旧 getKetcher 调用需迁移到 getSnapshot 或原生实例。Viewer 支持 autoSize、enableToolbar、enableEdit、onEdit、toolbarActions、onReady 和 onError。

列表场景使用 `<Viewer lazy value={value}/>` 可延迟到距可视区约 320 px 时创建原生实例。默认立即挂载。开启 lazy 时请等待 onReady 后再读取 ref。

## 项目结构

| 目录或文件 | 职责 |
| --- | --- |
| src/session.ts、document.ts | 单实例文档、历史、导入、原始 KCJ 和旧版字段 |
| src/catalog.ts、controllers.ts | 工具分组、快捷键和原生操作适配 |
| src/render/ | 主题、元素配色、标签方向、键端点裁切、实例级渲染适配 |
| src/font-bar.tsx、typography.ts | 字体工具栏、选区、原生输入框、字号换算 |
| src/tools.tsx、button.tsx、panels.tsx、properties.tsx | 工具栏、菜单、周期表、模板库 |
| src/ketcher/ | 从本地 Ketcher 源码提取的静态 JSX 图标和 MOL 数据 |
| src/chemistry.ts、layout.ts | 结构导出、选区快照、按需启动的 Indigo Worker |
| src/viewer.tsx、viewer-editor.tsx | 原生 Viewer、视口适配、二次编辑 |
| example/ | 独立开发页和静态站点入口 |

同一页的每个编辑器拥有独立文档和操作历史。新增工具时，在 catalog 中声明入口，在 controllers 中映射到原生控制器或可撤销操作。禁止用 MOL 或 SMILES 往返替代 KCJ 编辑。当前范围为二维小分子、反应式及 Viewer，未包含 Ketcher 大分子模式、3D 查看器、自动原子映射或完整的 Ketcher API。

## 构建与测试

~~~sh
npm ci
npm run typecheck
npm test
npx playwright install chromium
npm run test:browser
npm run build:demo
npm run test:browser -- --built
npm pack
~~~

源码以 MIT 许可发布。Ketcher 的界面素材和模板沿用 Apache-2.0，来源及改动见 vendor/HCQR-NOTICE。可选的 `node scripts/import-ketcher.mjs /path/to/ketcher-react/src` 刷新已内置的资源，只在更新上游版本时运行。正常构建无此依赖。

vendor 包含内置 Kekule 浏览器文件、本地 Indigo Worker 及许可证。Worker 取自 HC Ketcher 独立服务构建，可用 node scripts/vendor-worker.mjs 本地服务构建文件路径 重新提取。浏览器入口使用动态加载，服务端渲染不要求 DOM。

在 Chemistry 工作区安装对应的前端包和 Playwright Chromium 后，可运行以下回归测试。备份只读，测试数据不随 npm 包分发。

~~~sh
node scripts/verify-backup.cjs ../chemistry_20261023_120207.sql.gz
~~~
