# Kekule → Ketcher 迁移会话记录

- 日期：2026-12-09
- 范围：Chemistry 前端（Next.js）与本地 Ketcher fork
- 状态：**本轮 Viewer 替换已回退，Kekule Viewer 恢复；此前完成的 Ketcher 编辑器迁移保留**

## 1. 会话目标

1. 用修改过的 Ketcher fork 替换 Kekule Composer，作为反应式编辑器。
2. KCJ（Kekule Chem JSON）继续作为文档存储格式。
3. Viewer 保持静态展示；本轮尝试把 Viewer 也改成 Ketcher 渲染，因效果/稳定性问题已回退。

## 2. 已完成并保留的改动

- Ketcher 编辑器接入：
  - `frontend/components/ketcher/ketcher-editor.tsx`
  - `frontend/components/ketcher/composer.tsx`
  - `frontend/components/ketcher/ketcher-editor-dynamic.tsx`
- Ketcher KCJ 序列化/反序列化：
  - `editor/ketcher/packages/ketcher-core/src/domain/serializers/kcj/kcjSerializer.ts`
  - `editor/ketcher/packages/ketcher-core/src/domain/entities/kcjGlyph.ts`
- 电子推移箭头（electron-pushing arrow）：
  - Ketcher 实体、渲染器、操作、工具、右键菜单、选择工具端点拖动。
- 反应式编辑 UI：
  - `ReactionSchemeView.tsx` 使用 Ketcher Composer 编辑，16:9 弹窗。
  - 反应预测、SMARTS 校验等弹窗改为 Ketcher Composer。
- 反应预测数据保护：
  - 后端拒绝含 query/dummy atom 的产物模板；前端拒绝返回含 dummy atom 的 MolBlock。
- 其他会话内 UI/数据修复：i18n、RDKit 辅助函数、评审页等。

## 3. 本轮被回退的改动（Viewer 替换实验）

尝试内容：

- 新增 `frontend/components/ketcher/ketcher-viewer.tsx`，使用 `ketcher-core` 的 `Render` 直接渲染 KCJ/MOL/SMILES。
- 删除 Kekule Viewer 组件、`kekule`/`kekule-react` 依赖、`frontend/vendor/kekule`。
- 修改 `ReKcjGlyph`，按原子标签实际边界裁剪箭头端点（`getShiftedSegmentPosition`），解决 0.22 model unit 间隙在屏幕上仍落在 13px 标签内的问题。
- 增加 Turbopack `root` 配置，修复多次 `next build` 后 dev server 的 workspace root 误判。

回退内容：

- 恢复 `frontend/components/kekule-react/viewer.tsx`（回退前的工作区版本，含此前的 0.22 stick offset、坐标系和元素颜色处理）。
- 恢复 `frontend/components/kekule-react/kekule-react.tsx`、`composer.tsx`。
- 恢复 `frontend/types/kekuls.d.ts`、`frontend/types/kekule-react.d.ts`。
- 恢复 `frontend/vendor/kekule`。
- `frontend/package.json` / `pnpm-lock.yaml` 恢复 `kekule`、`kekule-react` 依赖与 override。
- 四个 Viewer 引用恢复为 `@/components/kekule-react/viewer`。
- 删除 `frontend/components/ketcher/ketcher-viewer.tsx`。
- `ReKcjGlyph` 恢复为本轮之前的版本：端点使用 glyph 的 `start/end`，不再按标签边界裁剪。
- 移除 Turbopack `root` override（dev 当前可正常启动；若再次出现 root 误判，可把 `root: process.cwd()` 加回 `next.config.ts`）。

保留：

- Ketcher 编辑器、KCJ 序列化、箭头编辑、反应预测保护等此前会话成果。
- `next.config.ts` 中的 Ketcher `transpilePackages` 与 `serverExternalPackages: ["paper"]`。

## 4. 回退后的当前状态与已知问题

- 静态 Viewer 重新使用 Kekule；样式是 Kekule 风格，不是 Ketcher 风格。
- Viewer 中电子箭头仍可能贴到原子上：
  - 端点仅在 model 坐标中偏移 `0.22`。
  - 该偏移随 zoom 缩小，而原子标签字号是屏幕像素（13px），因此端点可能仍落在标签 bbox 内。
- Ketcher 编辑器中的箭头端点同样恢复为旧的 0.22 模型间隙，没有标签边界裁剪。
- 本轮实验的代码/备份：
  - `/tmp/chemistry-session-before-revert.patch`
  - `/tmp/chemistry-session-untracked.tgz`
  - git stash commit `5c75ccbadc84632cc2fdac87418cfda20cb5dac4`
  - 这些是临时文件，系统清理后可能丢失；如需长期保留，应转存到仓库或提交。

## 5. 验证

- `cd frontend && corepack pnpm@10.14.0 exec tsc --noEmit`：通过。
- `cd frontend && corepack pnpm@10.14.0 build`：通过，22 条路由。
- `http://localhost:3000`、`http://localhost:3001`：200。
- Python RDKit 服务：`http://127.0.0.1:5000`（根路径 404，服务本身运行）。

## 6. 后续建议

如果还要继续解决“Viewer 箭头贴原子 / Viewer 不是 Ketcher 风格”：

1. 不要只改 model 坐标的固定 gap；应在渲染阶段按屏幕坐标的原子标签 bbox 裁剪，或使用 Ketcher 的 `Render`/`ReKcjGlyph` 渲染。
2. 若改用 Ketcher `Render` 作为静态 Viewer：
   - 需要手动实现 fit/center（核心 `Render` 的 `autoScale` 不会自动居中）；
   - 用 `ResizeObserver` 重新 fit；
   - KCJ/MOL 不需要 Indigo；SMILES 才需要懒加载 `ketcher-standalone`。
3. 若继续用 Kekule Viewer：
   - 箭头端点要按标签 bbox 做屏幕空间裁剪，而不是仅依赖 `useStickingOffset`；
   - 样式只能逼近 Ketcher，无法做到完全一致。

## 7. 2026-12-09 后续修复：Viewer 改回 Ketcher 渲染

目标：解决 Viewer 中电子箭头仍贴原子，以及 Viewer 只是 Kekule “换皮”的问题。

实现（未改动 Ketcher fork，无需重新构建）：

- `frontend/components/kekule-react/viewer.tsx` 重写为直接用 `ketcher-core` 的 `Render` 静态渲染，保留原有 props（`value`、`className`、`onChange`、`enableEdit`、`autoSize`）。
- 使用 `microModeScale: 40`：与编辑器一致的 2px 键线、13px Arial 标签、Ketcher 元素颜色、Ketcher 反应箭头/加号/文本。
- fit/center：读取 `ctab.getVBoxObj()` 计算内容尺寸，通过 `autoScale + rescaleAmount` 居中；只缩小不放大，保持与编辑器 100% 相同的键长和标签大小；`ResizeObserver` 在容器变化后重新 fit；零尺寸容器延迟到有尺寸再挂载。
- 正文反应式（`ReactionSchemeView`）使用 `autoSize`：只按宽度缩放，高度由内容决定（`内容高度 + 上下各 12px`，最小 80px），分子多、画布高时 Viewer 跟着变高，不再把整张图压进固定的 260px 高度。
- 电子箭头：首遍渲染后读取 `ReAtom.visel.exts` 的真实标签包围盒，用 `ReAtom.getShiftedSegmentPosition` 判断端点是否落进标签；只有落入时才推到“标签边缘 + 2 个 canvas px”，并随整体等比例缩放。只外推不内收，已有的 0.22 gap 不会被放大；上限为箭头长度的 55%，避免短箭头被标签吞掉。注意该函数要求单位方向向量，传未归一化向量会把偏移乘上向量长度，导致间隙异常大。
- 老数据兼容：
  - 摊平 `Kekule.ChemDocument` / `ChemSpaceElement` / `ChemObjList` 等容器；
  - `Kekule.Glyph.Arc` → `Kekule.Glyph.ElectronPushingArrow`（老 KCJ 的电子箭头类型）；
  - `Kekule.Glyph.ChemConditionSymbol` → `Kekule.TextBlock`（heat → △，light → hν）；
  - KCJ 用 `KcjSerializer`，MOL 用 `MolSerializer`（不需要 Indigo）；SMILES 才懒加载 `ketcher-standalone`。

验证：

- `cd frontend && corepack pnpm@10.14.0 exec tsc --noEmit`：通过。
- `cd frontend && corepack pnpm@10.14.0 exec eslint components/kekule-react/viewer.tsx`：通过。
- happy-dom + React 挂载冒烟：KCJ 能渲染出 bond / rxn-arrow / rxn-plus / kcj-electron-arrow；原子标签颜色、13px 字号、2px 键线与 Ketcher 一致。
- 74 份历史 Kekule JSON 全部可通过 `KcjSerializer` 反序列化（13 份含电子箭头，0 失败）。

端口：已结束改造前占用 3000（`next dev`）、3001（`next start`）的旧进程；随后 19:47 又出现了新的同名进程（应为手动重启），当前 3000/3001 仍在监听。3000 是 dev，会加载本次改动；3001 是 `next start` 的旧构建，不重新 build 不会包含本次改动。

## 8. 2026-12-11 箭头弯曲手柄与孤对电子

箭头弯曲手柄：

- 现象：箭头中间的弯曲手柄必须点在圆点下方一点才能拖动。
- 原因：KCJ glyph 的二次贝塞尔控制点不在曲线上（控制点离弦的距离是曲线中点离弦距离的 2 倍）；而 `findClosestKcjGlyph` 只认曲线 0.3 model unit 以内的点击，点正好落在圆点上时找不到 glyph，点击被当成空白画布。
- 处理（`editor/ketcher` fork）：
  - `KcjGlyph.getCurvePoint()` 返回 t=0.5 的曲线中点，`setCurvePoint()` 反算 `control = 2 * point - 弦中点`；
  - 弯举手柄画在 `getCurvePoint()` 上，拖动时曲线中点跟随指针；
  - 但 `makeAdditionalInfo()` 里还有一份自己的 `[start, end, getControl()]` 数组，没走 `getReferencePoints()`，所以第一版修完后圆点仍画在控制点上（用户看到的“还是偏在线外”）；现已改为复用 `getReferencePoints()`；
  - `SelectTool.mousedown` 先检查已选中 glyph 的手柄，命中后直接开始拖拽，不再依赖 `findItem`；
  - 端点手柄命中半径 0.35 model unit，弯举手柄 0.2（8 px），避免抢走箭头中部附近键/原子的点击；
  - 未选中的箭头从中间拖动仍然是整体移动（先选中，再出现弯举手柄）。
- 验证：
  - `ketcher-core` 新增 `src/domain/entities/__tests__/kcjGlyph.test.ts`（5 条，含曲线中点与 control 的互算、raw `controlPoints` 同步）；
  - `ketcher-react` `select.test.ts` 新增 2 条手柄命中测试；
  - `tsc --noEmit`（core/react）、Prettier 通过；
  - 重新构建 `ketcher-core` / `ketcher-react`，并把 dist 同步到 `frontend/node_modules/.pnpm/...` 的硬链接副本；3000 dev 自动重编译，无需重启 Next。

孤对电子 / 单电子：

- 本 fork（Ketcher 3.23.0-rc.1）没有 lone pair 实体、工具或 KET 字段；全仓搜索 `lonePair` 无结果。
- 单电子：双击原子 → Atom 对话框 → 自由基（Radical）→ 单自由基；渲染为原子上方一个点，KCJ/MOL 都以 `radical`/`RAD=2` 保存。
- 双点（看起来像孤对）：只能选“双自由基（单线态）”（RAD=1），会画两个点；但语义是单线态双自由基，价态检查按 2 个自由基电子计，放在 O/N 上会报 valence warning，不是真正的孤对电子。
- 纯图形孤对：用左侧文本工具（T）输入 `:` 或 `..`，缺点是文本对象不会随原子移动。
- 如需真正的孤对/单电子标注（点原子生成、跟随原子移动、写入 KCJ、Viewer 可见），可沿用现有 KcjGlyph 机制新增一种 glyph。→ 已在第 9 节实现孤对电子。

## 9. 2026-12-11 原子标注：孤对、电荷、单电子

数据模型：

- `Atom` 新增 `lonePairs?: number[]`（角度数组）、`chargeAngle?`、`radicalAngle?`；都是标注位置，不是价态模型的一部分。随原子移动/删除，undo、复制粘贴通过 `new Atom(this)` 一起复制。
- 不放进 `Atom.attrlist`：Atom 对话框的 reset 只遍历 attrlist，放进去会被“应用原子属性”清空。
- 几何常量：`LONE_PAIR_RADIUS = 0.28`、`CHARGE_RADIUS = 0.3`、`RADICAL_RADIUS = 0.3` model unit；孤对两点沿切向各偏 `LONE_PAIR_DOT_GAP = 0.11`。默认电荷角度 -π/4（右上），自由基 -π/2（正上）。
- KCJ：原子节点新增 `lonePairs` / `chargeAngle` / `radicalAngle`；`flipKcjY` 在 y 翻转时同步取反，保证 Ketcher（y-down）与 KCJ（Kekule y-up）一致。MOL/KET 没有对应字段，导出会丢标注（不影响化学结构）。

渲染：

- `ReAtom.show()` 在标签之外单独画标记：电荷文字、自由基点/帽、孤对两点。加入 `visel.boundingBox`（Viewer 会自动算进 fit），但不加入 `visel.exts`，避免箭头端点把它们当成原子标签继续外推。
- 电荷/自由基不再贴着标签右侧/上方，而是固定在半径上，因此可以围绕原子旋转；旧的标签布局不再参与定位。

交互：

- 工具栏：原 bond 组的 `charge-plus` / `charge-minus` 移出，和新的“单电子”(`radical`)、孤对电子(`lone-pair`) 组成 `charges` 组；箭头组里不再有孤对按钮。点原子添加，点标记删除，按住标记拖动旋转。
- 电荷/自由基/孤对三个工具都支持拖动旋转；选择工具（select）也可以：点孤对圆点优先于箭头端点（`LONE_PAIR_DOT_HIT_RADIUS = 0.09`），点中心仍可拖箭头端点。拖动时在标记下显示 `#57FF8F` 半透明高亮圈。
- 电子箭头工具：起点落在任意 marker 0.18 model unit 内时吸附，箭头尾巴放在 marker 中心再沿“原子→marker”方向外推 `KCJ_BOUND_MARKER_GAP = 0.12` model unit（约 4.8px），不再紧贴标记；绑定记录为 `donorMarker = { atomId, type, index }`（type 为 `lone-pair` / `charge` / `radical`），悬停时显示高亮圈。之后旋转 marker 或移动原子，箭头尾巴跟着走（`AtomMarkerAngleUpdate` / `KcjGlyphSyncBindings`）。手动拖箭头尾部会解除绑定。
- KCJ 重新加载后，根据箭头起点与 marker 中心/尾巴位置的几何距离（0.15 以内）自动恢复 `donorMarker` 绑定。

测试：

- `ketcher-core`：`lonePair.test.ts`（孤对/电荷/自由基几何、clone、角度 KCJ round-trip），`kcjGlyph.test.ts`，KCJ serializer 回归；
- `ketcher-react`：`markerTools.test.ts`（电荷/单电子工具添加、点标记删除）、`lonePairInteraction.test.ts`（标记位置、旋转同步箭头、KCJ round-trip 重连、电荷旋转）、`lone-pair.test.ts`（工具添加/删除/旋转）、`electron-arrow.test.ts`（箭头起点吸附 marker 并绑定）、`kcjGlyphBendHandle.test.ts`（弯曲手柄始终在曲线上）；
- `tsc --noEmit`（core/react/frontend）、ESLint、Prettier 通过；core/react dist 已重建并同步，3000 dev 自动重编译。


## 10. 2026-12-11 抽出独立包 hc-kekule-plus.js

目标：不再把编辑器代码散落在 `frontend/components/ketcher`、`frontend/components/kekule-react`，而是像 Kekule.js / Ketcher.js 一样作为一个可安装、可发布的库使用。

包结构：

- 新目录 `hc-kekule-plus.js/`（与 `editor`、`frontend` 平级），npm 包名 `hc-kekule-plus.js`，MIT。
- `src/index.ts` → `Composer`、`Viewer`、`KetcherEditorRef` 等类型、`VERSION`。
- `src/composer.tsx`：原来的 `components/ketcher/composer.tsx`，但把 `next/dynamic + ssr:false` 换成“在 `useEffect` 里动态 `import()` ketcher-react”，因此不再依赖 Next，Remix/Vite SSR 也能用。
- `src/viewer.tsx`：原来的 `components/kekule-react/viewer.tsx`（Ketcher 渲染 + 电子箭头端点裁剪）。
- `src/ketcher-editor.tsx`：原 `components/ketcher/ketcher-editor.tsx`，作为 `hc-kekule-plus.js/editor` 子路径导出。
- `src/kekule/`：原 Kekule.js `KekuleChemWidget` / `KekuleComposer`，移到可选子路径 `hc-kekule-plus.js/kekule`（peer `kekule` 标记为 optional）。
- 构建：纯 `tsc`（ESM，保留每个文件的 `"use client"` 指令）+ `scripts/build.mjs` 把 `ketcher-react/dist/index.css` 拷成 `dist/style.css`。不打包 ketcher 依赖，避免 `ketcher-standalone` 的 73MB wasm 进入产物。

使用方式：

- `frontend/package.json`：`"hc-kekule-plus.js": "file:../hc-kekule-plus.js"`。
- 8 个调用点从 `@/components/...` 改成 `import { Composer, Viewer } from "hc-kekule-plus.js"`；三个 `dynamic()` 改为 `import("hc-kekule-plus.js").then((m) => m.Composer)`。
- `app/layout.tsx` 增加 `import "hc-kekule-plus.js/style.css"`（Ketcher 全局样式只需一次）。
- 删除 `frontend/components/ketcher`、`frontend/components/kekule-react`。

依赖解析（重要）：

- `ketcher-core` / `ketcher-react` / `ketcher-standalone` 是 peerDependencies，必须由宿主提供 HC fork。
- 包内 `.npmrc` 设为 `omit=peer`：否则在本包目录 `npm install` 会自动装官方同版本 ketcher，运行时优先命中包内副本，出现 `ketcher.getKCJ is not a function`、Viewer `Convert error`（两份 Indigo）。
- 宿主的安装方式必须是 `file:`（pnpm 会复制到 `frontend/node_modules/...`），不能用 `link:`：`link:` 解析到包真实路径后，会跳过 `frontend/node_modules` 里的 peer，直接 Module not found。当前手工把 `dist` 复制到 `frontend/node_modules/hc-kekule-plus.js`，与 `ketcher-*` 的 file: 副本一致；后续 `pnpm install` 会按 `file:` 重建。

验证：

- 包内 `npm run typecheck`、`npm run build`、`npm pack --dry-run`（72 kB，仅 dist/README/LICENSE，样式 184 kB 单独在 `dist/style.css`）。
- `frontend` `tsc --noEmit` 通过；改动文件 ESLint 无新增问题（剩余 `no-explicit-any` 为原有代码）。
- 用 Playwright 打开临时探针页：Composer 渲染出 `.ketcher-root`（59 个 SVG，显示 CH3OH），无 pageerror；验证后已删除探针页。
- 排查时 3000 dev 的 Turbopack 进程一度卡死（端口仍监听但不响应），已重启；日志在 `/tmp/next-dev.log`。

补充（Viewer SMILES）：

- 浏览器探针发现 Viewer 传 SMILES 时报 `Convert error!`。原实现走 `FormatterFactory`，有两个问题：它把 `structService.layout` 解绑后再调用（standalone service 依赖 `this.EE`），且 options 合并要求一个已注册的 Ketcher 实例 id（Viewer 没有）。
- 改为直接用 `StandaloneStructServiceProvider` 创建 service，`await service.info()` 后调用 `service.layout({ struct, output_format: "chemical/x-indigo-ket" })`，再用 `KetSerializer` 反序列化；所有 SMILES 解析排进一个队列串行执行，避免共享 worker 的事件互相消费。
- 复测：Viewer 单独、Viewer+Composer 同页都能渲染 CH3OH，控制台无 error/warning；临时探针页已删除。

锁文件：

- `frontend/pnpm-lock.yaml` 在本轮之前就与 package.json 不同步（ketcher file: 依赖、tiptap 依赖等），本次没有强行重写；在能运行 pnpm 的环境执行一次 `pnpm install` 即可把 `hc-kekule-plus.js` 的 file: 条目补进锁文件并重建 `node_modules` 副本。

## 11. 2026-12-11 关闭鼠标跟随的“虚影”预览

现象：选中苯环模板或某个原子后、还没有单击落笔时，鼠标上会跟着一个半透明的结构/原子标签。

来源（两处，都在 Ketcher 内部）：

- 原子工具：`AtomTool` 调用 `editor.hoverIcon.show()`，`HoverIcon` 是一个跟随 `lastCursorPosition` 的 Raphael 文本（opacity 0.7）。
- 环/模板工具：`TemplatePreview.movePreview()` 在空白画布上用 `fromTemplateOnCanvas` 把整个模板作为 `isPreview` 结构插进当前 molecule，跟着鼠标移动；悬停到原子/键上时还会显示“连接预览”。

改法（新增渲染选项，默认行为不变）：

- `ketcher-core`：`RenderOptions` 新增可选 `showToolPreview?: boolean`，默认 `true`（`application/render/options.ts`）。
- `ketcher-react`：`HoverIcon.show()` 在 `showToolPreview === false` 时直接返回；`TemplatePreview.movePreview()` 在关闭时 `hidePreview()` 后返回，浮动预览和连接预览都不再绘制。
- `hc-kekule-plus.js`：`KetcherEditor` / `Composer` 新增 `showToolPreview` prop，**默认 false**；`handleInit` 里通过 `ketcher.editor.options({ showToolPreview })` 应用（改选项后 userOptions 会保留，后续 viewOnly 重设不会丢）。

验证（无头 Chromium，临时页 `/kekule-probe-ghost`，已删除）：

- `editor.options().showToolPreview === false`；
- 选中 Benzene 后把鼠标移到空白画布：`struct().atoms.size === 0`、`bonds.size === 0`（无虚影）；
- 单击后：6 atoms / 6 bonds（落笔功能正常）；
- 选中 Chlorine 后移动鼠标：`hoverIcon.isShown === false`、元素 `display: none`；
- core / react 的 Prettier、ESLint、`tsc --noEmit`（react）通过；core/react 重新构建并同步到 `frontend/node_modules/.pnpm` 副本，`hc-kekule-plus.js` 重建并同步；frontend `tsc --noEmit` 通过。
