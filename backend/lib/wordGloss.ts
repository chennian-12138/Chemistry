import "./env";
import OpenAI from "openai";

/**
 * 生词中文释义生成。
 *
 * 文献生词由 Zotero 插件同步进来时常常只有英文释义（甚至是整句英文定义），
 * App 侧的单词卡需要中文意思。这里在「入库/取词」链路上用 LLM 补一条简短中文释义。
 *
 * 约定：
 *   - 已经有中文的释义一律不碰（见 hasChinese）；
 *   - 只补空位，绝不覆盖已有内容（见 resolveStoredMeaning）；
 *   - 任何失败（缺 key、网络错误、超时、返回无法解析）都静默降级：
 *     返回空结果、不抛异常，最多打一条 warn，绝不影响同步主流程。
 *
 * LLM 调用沿用 chat.ts 的既有约定：openai SDK + LLM_BASE_URL / LLM_API_KEY /
 * LLM_MODEL，thinking 显式关闭，只取 message.content（忽略 reasoning_content）。
 */

// 中文判定：CJK 统一表意文字基本区（U+4E00–U+9FFF）
const CJK_RE = /[\u4E00-\u9FFF]/u;

// 单次请求超时：释义是尽力而为，卡住就放弃，别拖住同步接口
const DEFAULT_TIMEOUT_MS = 6_000;
// 整个释义阶段的总预算：多批时不超过这个时间
const DEFAULT_TOTAL_TIMEOUT_MS = 10_000;
// 每次 LLM 调用处理多少个词
const DEFAULT_BATCH_SIZE = 30;
// 单次调用最多处理多少个候选词（防止一次 pull 塞进来几百条）
const DEFAULT_MAX_ENTRIES = 120;
// 释义长度上限，避免模型啰嗦把单词卡撑爆
const MAX_GLOSS_CHARS = 30;
// 拼进 prompt 的单条英文文本上限（释义/例句可能很长）
const MAX_PROMPT_TEXT = 400;

/** 文本是否已含中文。含中文即视为「已有释义」，不再生成、不予覆盖。 */
export function hasChinese(text: string | null | undefined): boolean {
  return typeof text === "string" && CJK_RE.test(text);
}

/**
 * 归一化后的词 key（trim + 小写），与 wordsync 的 wordKeyOf 保持一致，
 * 也是 ensureChineseGloss 返回 Map 的键。
 */
export function glossKeyOf(word: string): string {
  return word.trim().toLowerCase();
}

export interface GlossCandidate {
  /** 英文单词（必填） */
  word: string;
  /** 现有释义；含中文会被跳过，为空则仅凭 word/hint 生成 */
  meaning: string;
  /** 可选英文线索（如例句），仅在 meaning 为空时辅助理解 */
  hint?: string;
}

/** 一次「给 prompt、返回模型正文」的调用；抽出来便于测试注入桩实现。 */
export type GlossCompleter = (prompt: string) => Promise<string>;

export interface EnsureChineseGlossOptions {
  /** 注入自定义 LLM 调用（测试用）；不传则使用 DeepSeek 配置 */
  complete?: GlossCompleter;
  /** 单次 LLM 请求超时（毫秒），默认 6000 */
  timeoutMs?: number;
  /** 整个释义阶段的时间预算（毫秒），默认 10000 */
  totalTimeoutMs?: number;
  /** 每次 LLM 调用处理多少个词，默认 30 */
  batchSize?: number;
  /** 单次调用最多处理多少个候选词，默认 120 */
  maxEntries?: number;
  /** 覆盖模型名，默认取 LLM_MODEL（值即 deepseek-v4-flash） */
  model?: string;
}

/**
 * 最终入库/返回的释义。
 *
 * 规则（与 wordsync 的「补空、不覆盖」合并语义一致）：
 *   1. 已有非空释义 → 原样保留，永不被覆盖；
 *   2. 新释义本身已含中文 → 直接用；
 *   3. 否则中文释义优先，LLM 失败（gloss 为空）时回落到英文原文。
 */
export function resolveStoredMeaning(
  existingMeaning: string,
  incomingMeaning: string,
  gloss: string,
): string {
  if (existingMeaning) return existingMeaning;
  if (hasChinese(incomingMeaning)) return incomingMeaning;
  return gloss || incomingMeaning;
}

function clampText(text: string): string {
  return text.length > MAX_PROMPT_TEXT ? text.slice(0, MAX_PROMPT_TEXT) : text;
}

interface PromptItem {
  /** 结果 Map 的键（glossKeyOf(word)，word 为空时回落到 meaning） */
  key: string;
  word: string;
  definition: string;
  hint: string;
}

function buildPrompt(items: PromptItem[]): string {
  // index 用批次内的局部序号，与 parseGlosses/回调下标一一对应
  const payload = items.map((item, index) => {
    const row: Record<string, string> = { index: String(index) };
    if (item.word) row.word = item.word;
    if (item.definition) row.definition = clampText(item.definition);
    if (item.hint) row.hint = clampText(item.hint);
    return row;
  });

  return [
    "你是英汉词典编辑。为下面每个英文单词或英文释义给出最贴切的中文释义。",
    "要求：",
    "1. 只输出中文释义本身，不要拼音、不要词性前缀（如 n./v./adj.）、不要解释、不要例句、不要 Markdown。",
    "2. 尽量简短，控制在 20 个汉字以内。",
    "3. 输入是英文释义时，概括出它对应的中文词或术语（例：a box of equipment that children can use to perform simple chemistry experiments -> 化学实验套装）。",
    "4. 输入是多词专业术语时，给出自然、通用的中文术语，不要逐字直译（例：abruptly -> 突然地）。",
    '5. 只输出一个 JSON 对象，键为条目的 index，值为中文字符串，例如 {"0":"突然地","1":"化学实验套装"}，不要输出多余内容。',
    "输入：",
    JSON.stringify(payload),
  ].join("\n");
}

/** 去掉代码块围栏与首尾引号、词性前缀，只保留第一行中文释义。 */
function sanitizeGloss(value: unknown): string {
  if (typeof value !== "string") return "";
  let text = value.trim();
  if (!text) return "";
  // 可能带 ```json 围栏
  text = text.replace(/^```[a-z]*\s*/i, "").replace(/```$/u, "").trim();
  // 只取第一行，避免模型附赠解释
  const firstLine = text.split(/\r?\n/u)[0] ?? "";
  text = firstLine.trim();
  // 首尾引号 / 括号 / 强调符
  text = text
    .replace(/^[*_`"'「『（(\[]+/u, "")
    .replace(/[*_`"'」』）)\]]+$/u, "")
    .trim();
  // 词性前缀
  text = text.replace(
    /^(?:n|v|vt|vi|adj|adv|prep|conj|pron|num|art|int|interj|abbr)\.\s*/iu,
    "",
  );
  text = text.replace(
    /^(?:名词|动词|形容词|副词|介词|连词|代词|数词|冠词|感叹词)[:：]?\s*/u,
    "",
  );
  text = text.replace(/^[:：\-—\s]+/u, "").trim();
  if (!hasChinese(text)) return ""; // 英文回显/乱码一律丢弃
  return text.length > MAX_GLOSS_CHARS ? text.slice(0, MAX_GLOSS_CHARS) : text;
}

function collectGlosses(
  parsed: unknown,
  count: number,
  out: Map<number, string>,
): void {
  const consume = (key: unknown, value: unknown): void => {
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0 || index >= count) return;
    const gloss = sanitizeGloss(value);
    if (gloss) out.set(index, gloss);
  };

  if (Array.isArray(parsed)) {
    parsed.forEach((value, index) => consume(index, value));
    return;
  }
  if (!parsed || typeof parsed !== "object") return;

  const obj = parsed as Record<string, unknown>;
  // 容忍模型自作主张套一层外壳
  for (const wrapper of ["glosses", "result", "results", "data", "translations"]) {
    const inner = obj[wrapper];
    if (Array.isArray(inner)) {
      inner.forEach((value, index) => consume(index, value));
      if (out.size > 0) return;
    } else if (inner && typeof inner === "object") {
      for (const [key, value] of Object.entries(inner as Record<string, unknown>)) {
        consume(key, value);
      }
      if (out.size > 0) return;
    }
  }
  for (const [key, value] of Object.entries(obj)) {
    if (value && typeof value === "object") {
      const nested = value as Record<string, unknown>;
      consume(
        key,
        nested.gloss ??
          nested.meaning ??
          nested.zh ??
          nested.chinese ??
          nested.translation ??
          nested.text,
      );
    } else {
      consume(key, value);
    }
  }
}

/** 解析模型返回的 JSON，取 index -> 中文释义；解析失败返回空 Map，不抛异常。 */
function parseGlosses(raw: string, count: number): Map<number, string> {
  const out = new Map<number, string>();
  const cleaned = raw.trim().replace(/^```[a-z]*\s*/i, "").replace(/```$/u, "").trim();
  if (!cleaned) return out;

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    // 模型偶尔在 JSON 前后夹带文字：截取第一个 { 到最后一个 } 再试一次
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start < 0 || end <= start) return out;
    try {
      parsed = JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return out;
    }
  }
  collectGlosses(parsed, count, out);
  return out;
}

/** 默认调用：DeepSeek 兼容 OpenAI 协议，关思维链，只取 content。 */
function createDeepSeekCompleter(
  timeoutMs: number,
  modelOverride?: string,
): GlossCompleter {
  const client = new OpenAI({
    apiKey: process.env.LLM_API_KEY,
    baseURL: process.env.LLM_BASE_URL || "https://api.deepseek.com",
    timeout: timeoutMs,
    // 释义是尽力而为：严格超时，不做重试放大延迟
    maxRetries: 0,
  });
  const model = modelOverride || process.env.LLM_MODEL || "deepseek-v4-flash";

  return async (prompt: string): Promise<string> => {
    const res = await client.chat.completions.create({
      model,
      temperature: 0.2,
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" },
      // deepseek-v4-flash 默认开思维链，显式关闭；只取 content，忽略 reasoning_content
      thinking: { type: "disabled" },
    } as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming & {
      thinking: { type: "disabled" | "enabled" };
    });
    return res.choices[0]?.message?.content ?? "";
  };
}

/**
 * 为缺少中文的释义批量生成简短中文释义。
 *
 * 返回 Map：键为 glossKeyOf(word)（等同 wordsync 的 wordKey），值为中文释义。
 * 输入中已有中文、或完全没有英文可译的条目会被跳过，不占用 LLM 调用。
 * 任何失败都返回「已成功的那部分」（可能为空 Map），绝不抛异常。
 */
export async function ensureChineseGloss(
  entries: GlossCandidate[],
  options: EnsureChineseGlossOptions = {},
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (!Array.isArray(entries) || entries.length === 0) return result;

  const maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_MAX_ENTRIES);
  const batchSize = Math.max(1, options.batchSize ?? DEFAULT_BATCH_SIZE);
  const totalTimeoutMs = Math.max(
    1,
    options.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS,
  );
  const timeoutMs = Math.max(1, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  // 先筛出真正需要释义的词：已有中文跳过；没有任何英文跳过；同 key 去重
  const pending: PromptItem[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const word = String(entry?.word ?? "").trim();
    const meaning = String(entry?.meaning ?? "").trim();
    const hint = String(entry?.hint ?? "").trim();
    if (hasChinese(meaning)) continue;
    if (!word && !meaning && !hint) continue;
    const key = glossKeyOf(word) || glossKeyOf(meaning);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    pending.push({
      key,
      word,
      definition: meaning,
      hint,
    });
    if (pending.length >= maxEntries) break;
  }
  if (pending.length === 0) return result;

  let complete: GlossCompleter;
  if (options.complete) {
    complete = options.complete;
  } else {
    if (!process.env.LLM_API_KEY) {
      console.warn("[wordGloss] 未配置 LLM_API_KEY，跳过中文释义生成");
      return result;
    }
    try {
      complete = createDeepSeekCompleter(timeoutMs, options.model);
    } catch (err) {
      console.warn(
        "[wordGloss] 初始化 LLM 客户端失败，跳过中文释义生成:",
        err instanceof Error ? err.message : err,
      );
      return result;
    }
  }

  const startedAt = Date.now();
  for (let offset = 0; offset < pending.length; offset += batchSize) {
    if (Date.now() - startedAt >= totalTimeoutMs) {
      console.warn(
        `[wordGloss] 释义生成超出时间预算（${totalTimeoutMs}ms），剩余 ${pending.length - offset} 条跳过`,
      );
      break;
    }
    const chunk = pending.slice(offset, offset + batchSize);
    try {
      const raw = await complete(buildPrompt(chunk));
      const parsed = parseGlosses(raw, chunk.length);
      for (const [index, gloss] of parsed) {
        const item = chunk[index];
        if (item) result.set(item.key, gloss);
      }
    } catch (err) {
      // 单批失败不影响其它批次，更不影响同步主流程
      console.warn(
        "[wordGloss] 生成中文释义失败，跳过该批:",
        err instanceof Error ? err.message : err,
      );
    }
  }

  return result;
}
