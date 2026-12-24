This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## 本地开发

在 `frontend` 目录安装锁定版本的依赖，再启动开发服务。

```bash
corepack pnpm install --frozen-lockfile
npm run dev
```

浏览器访问 [http://localhost:3000](http://localhost:3000)。单分子 SMARTS 校验在浏览器内运行，首次校验时加载 `public/rdkit` 中的 RDKit WASM。反应预测和批量结构搜索需要启动 Express 与 Python 服务，可在 `backend` 目录运行 `npm run dev`。

开发脚本使用 Turbopack。Tailwind CSS 与 PostCSS 插件使用同一锁定版本，PostCSS 从 `frontend` 解析依赖。生产构建使用 `npm run build`。

## 在数据上传中生成 SMARTS

在「SMARTS 反应模式」中，点击输入框旁的魔杖。反应物、试剂和产物分别绘制，每行一个分子。

1. **框选核心**　用 hcqr.js 绘制或粘贴一个示例分子，用选择工具框住连续的核心原子，点击「用选区作为核心」。也可以只选一根键，或点击「整个结构作为核心」。需要映射的氢必须显式画出。提取时画布保持原样，重新提取会清空手动设置的外围条件。
2. **外围与映射**　点击绿色核心原子，选择「正选」或「反选」。点击相邻灰色原子会使用示例中的键型，使用元素按钮则可指定任意键、单键、双键、三键或芳香键。正选要求存在指定邻居，多条可选「全部满足」或「满足任一」。反选禁止指定邻居。每条规则只检查当前位点直连的核心外原子，核心内部的邻居不计入条件。未选择的连接不受限制。点击已添加的条件可以移除它。
3. **核对映射**　每个核心原子都要有正整数映射号。生成器保留画布上已有的编号，补号时优先参考原式和反应另一侧，避开同一侧已占用的编号。外围条件中的原子不参与映射。产物使用具体原子和键，可以点击另一侧的元素编号换号。多个同种元素按顺序建议编号，需核对反应前后的原子对应关系。历史表达式也可在「编辑 SMARTS」中点击「补齐映射号」。生成器的校验不会改写已有记录。
4. **填入 SMARTS**　确认生成的表达式后点击「填入 SMARTS」或「替换原式」。需要手动调整时点击「微调」。填入后可用盾牌验证单项匹配，再用烧瓶检查整条反应的预测。

例如绘制 `[H]CCl`，只框选 H 和 C。假设其映射号分别是 1 和 2，默认生成 `[#1:1]-[C:2]`。选中 C，保持「任意键」，点「反选」和「卤素」，得到 `[#1:1]-[C;!$(*~[F,Cl,Br,I]):2]`。氯甲烷命中数从 3 变为 0，氯乙烷从 5 变为 3，保留了甲基上的 C–H。该条件不会排除连有氧的碳，也不会要求碳为饱和碳。

![在 C:2 上反选卤素并核对映射](../docs/smarts-generator-core.png)

在 `frontend` 目录使用 Node 22.18+ 或 24 运行 `node --test scripts/test-*.mjs`。在装有项目 Python 依赖的环境中，进入 `backend/python_service` 运行 `python -B -m unittest discover`。

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
