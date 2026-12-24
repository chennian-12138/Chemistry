# 旧 KCJ 在 hc-kekule-plus.js 中的兼容性

> 本页记录旧版编辑器。当前前端已切换到 [hcqr.js](hcqr.md)。

2026 年 12 月 15 日在 Chemistry 本地工作区验证，前端使用 `hc-kekule-plus.js@0.2.1`。下图上方是原版 Kekule.js Viewer，下方是 Ketcher 编辑画布。样本取自「苯环的硝化反应」，另外在画布中输入了两个结构简式。

![苯环硝化反应及乙醇、三氯化铝的预览和编辑效果](kcj-preview.png)

## 使用与保存

点击顶部 **H₂O** 工具，再点击画布并输入 `CH3CH2OH` 或 `AlCl3`，按回车确认。双击现有简式可以重写，清空后确认可以删除。工具支持撤销与重做。

- `CH3CH2OH` 保存为带折叠标签的分子，导出得到乙醇 `CCO`。三氯化铝保存为含 4 个原子和 3 根键的折叠结构。
- 如只能识别元素组成，KCJ 会保留分子式。MOL 与 SMILES 只导出有连接表的分子。要在某个原子上接键，需用结构工具编辑。
- 预览通过 `Kekule.ChemWidget.Viewer` 原生绘制，编辑画布使用 Ketcher 自己的字体、键宽和交互。可通过 `getViewer()` 获取实例。
- 推荐用 KCJ 保存反应式。原生的 `defAutoScaleRefLength` 表示参考长度。编辑时按正确的 Y 轴方向映射坐标，把硝基等子基团临时显示为标签，写回时复原嵌套的连接路径。未改动的对象保留原始数据。只打开再关闭时 `flush()` 返回 `null`。

## 验证范围

从 `chemistry_20261023_120207.sql.gz` 读取 187 份反应式和 74 份草稿中的 KCJ，共 261 份，按 JSON 去重后有 192 份。另有 8 个空字符串未计入。测试无需导入 SQL 或连接数据库。

| 检查 | 结果 |
| --- | --- |
| 同一 Chromium、中文语言、980 像素容器、相同画布尺寸、缩放与偏移下，逐像素对比原版 Viewer | 261 份图像相同，未检测到触边像素 |
| 在编辑器中载入后直接保存 | 261 份原始 KCJ 保持一致，3,133 根有效的顶层键全部载入 |
| 用户操作 | 简式放置、双击修改、撤销、重做、保存后重开、带硝基的分子单独导出均通过 |
| 另行构造的 3 份芳香胺样本 | 在备份的苯环与硝基苯上分别加入氨基，覆盖邻、间、对三个位置。3 份预览和原版一致，保存后 KCJ 不变，45 根顶层键全部载入。这些样本未计入备份统计 |
| 额外检查开发库里的 4 份 HC 格式文档 | 未编辑时保存对象一致。其中 2 份按 HC 自有字段补画了原版不会读取的电子或电荷标记，和直接读取原始数据的原版 Viewer 有像素差异 |

像素对比验证的是同一视口下的原生预览。不同系统、字体、缩放和 Ketcher 编辑画布不在逐像素一致的保证范围内。

### 需核对的原始数据

- 「羧酸的酯化反应」只含两个空分子，在原版和新版中均为空白。
- 「萘的氧化反应」中 `m5` 的双键 `b23` 只有一个端点 `[6]`。编辑器无法画出这根键，未改动的原始对象保留该记录。
- 「喹啉和异喹啉的还原反应」与「4 - 甲基嘧啶的亲核取代反应」的各部分在原图中相距较远。自动高度保留这些间距。
- 未找到标题为「芳香胺的硝化反应」的原始 KCJ。「苯胺类化合物的硝化反应」草稿中没有可提取的结构。本次用苯环、喹啉及异喹啉等硝化样本验证了位置和子基团连接。可用下方命令对指定 KCJ 单独测试。

## 复测

在 Chemistry 根目录运行。浏览器对照脚本读取前端已安装的包，使用 `frontend/vendor/kekule/dist` 作为原版。Playwright 和 Chromium 只用于测试，不进入应用依赖。

```bash
(cd hc-kekule-plus.js && npm test)
(cd frontend && corepack pnpm install --frozen-lockfile)
tools_dir=$(mktemp -d)
npm install --prefix "$tools_dir" --no-save playwright@1.62.1
"$tools_dir/node_modules/.bin/playwright" install chromium
NODE_PATH="$tools_dir/node_modules" node hc-kekule-plus.js/scripts/verify-backup.cjs chemistry_20261023_120207.sql.gz
```

最后一个参数也可以是单独的 `.kcj` 文件。脚本在临时目录启动只监听本机的 Next.js 进程，借助 Playwright 将化学对象传入浏览器。输出中的 `section_reaction/60` 表示备份内该表的第 60 行。空白和残缺键分别列在 `blank` 和 `malformed` 中，像素差异、触边、保存变化及键数不匹配出现在 `failures` 中并返回非零退出码。
