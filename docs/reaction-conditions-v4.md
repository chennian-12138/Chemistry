# 反应条件 v4：按需条件条目

> 2026-12 改造。替代 v3 的 8 个固定字段（temperature / pressure / ... / hydro）。

## 1. 为什么改

- v3 是固定 8 列，加“光照”要改 schema、迁移和前后端枚举；
- 自定义条件没有列可放；
- 表单强制 8 个下拉框，未填写时用 `"-"` 占位，噪声大；
- “未记录”和“明确无”（无溶剂 / 无水 / 避光）容易混。

v4 改成：**一条条件一行，按需添加；没添加就是未记录。**

## 2. 数据形状

前端/接口统一使用数组：

```ts
type ConditionEntry =
  | { key: "temperature" | "pressure" | "duration" | "concentration"
         | "solvent" | "microwave" | "light" | "acidityBasicity" | "hydro";
      value: string }
  | { key: "custom"; label: string; value: string };
```

- 内置 key 只允许枚举内的值；自定义统一 `key: "custom"`，名字放 `label`；
- `microwave` 是 flag 条件，`value` 固定为空字符串；
- `light` 的选项：`光照 / 避光 / 紫外光 / 可见光`；
- 没有 `"-"`。空数组 `[]` 表示明确没有条件，`undefined/null` 才允许回退旧数据。

示例：

```json
{
  "meta": {
    "conditions": [
      { "key": "temperature", "value": "室温" },
      { "key": "light", "value": "避光" },
      { "key": "microwave", "value": "" },
      { "key": "custom", "label": "催化剂", "value": "Pd/C 5%" }
    ]
  }
}
```

## 3. 数据库

新表 `reaction_condition`（Prisma model `ReactionCondition`）：

| 列 | 类型 | 说明 |
|---|---|---|
| id | text | cuid |
| reactionId | text | FK → reaction.id，级联删除 |
| key | text | 内置 key 或 `custom` |
| label | text? | 仅自定义条件使用 |
| value | text? | flag 条件为空 |
| position | int | 展示顺序 |

索引：`(reactionId)`、`(key, value)`。

旧的 `reaction.temperature` 等 8 列**先保留**，不再读写；确认新数据稳定后再单独清理。
旧的 `reaction_section` 条件列同样只作历史兼容。

建表/升级 SQL：`backend/scripts/apply-reaction-conditions.sql`，由 `deploy/upgrade.sh` 自动执行。

## 4. 代码位置

后端：

- `backend/lib/reaction-conditions.ts`：条件类型、选项、归一化、行转换、i18n；
- `backend/src/routes/reactions.ts`：创建/更新写 `reaction_condition`；
- `backend/src/routes/reactdic.ts`：详情返回条件数组；
- `backend/src/routes/review.ts`：审核详情/打回回填条件数组。

前端：

- `frontend/types/reaction-conditions.ts`：前端镜像；
- `frontend/src/dashboard/DataUp/ReactionConditions.tsx`：按需添加 UI；
- `frontend/components/reaction-editor/condition-chips.tsx`：详情/审核 chips。

## 5. 兼容

- 旧草稿的 `meta.conditions` 对象、旧 `reactionSections` 条件会在 `normalizeConditionEntries` 中归一化；
- 旧对象全为 `"-"` 时回退到 `reactionSections`；新数组 `[]` 不回退；
- 旧 API 客户端传对象也接受，新写入统一为数组。
