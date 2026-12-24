/**
 * 临时验证脚本（验证完即删）：不联网，用桩实现证明 wordGloss 的三条行为。
 *   (a) 纯英文释义会拿到中文
 *   (b) 已有中文释义完全不动、且不调用 LLM
 *   (c) LLM 调用失败/缺 key/输出损坏时静默降级、不抛异常、保留原文
 * 另验证 resolveStoredMeaning 的「永不覆盖已有内容」规则。
 */
import assert from "node:assert/strict";
import {
  ensureChineseGloss,
  resolveStoredMeaning,
  type GlossCompleter,
} from "../lib/wordGloss";

async function main(): Promise<void> {
  // (a) 纯英文释义 → 中文，且多条合并成一次调用
  const prompts: string[] = [];
  const okStub: GlossCompleter = async (prompt) => {
    prompts.push(prompt);
    return JSON.stringify({
      "0": "突然地",
      "1": "化学实验套装",
    });
  };
  const a = await ensureChineseGloss(
    [
      { word: "abruptly", meaning: "in a sudden and unexpected way" },
      {
        word: "chemistry set",
        meaning:
          "a box of equipment that children can use to perform simple chemistry experiments",
      },
    ],
    { complete: okStub },
  );
  assert.equal(a.get("abruptly"), "突然地");
  assert.equal(a.get("chemistry set"), "化学实验套装");
  assert.equal(prompts.length, 1, "多条应合并为一次 LLM 调用");
  assert.ok(prompts[0]?.includes("不要拼音"), "prompt 应含输出约束");
  assert.ok(prompts[0]?.includes("abruptly"), "prompt 应含待译词");
  console.log("(a) PASS 纯英文释义拿到中文，且批量合并为 1 次调用");

  // (a2) 多批：第 2 批及之后的结果也要能落回正确的词（局部 index 回归）
  let batchNo = 0;
  const multi = await ensureChineseGloss(
    [
      { word: "w1", meaning: "e1" },
      { word: "w2", meaning: "e2" },
      { word: "w3", meaning: "e3" },
    ],
    {
      batchSize: 2,
      complete: async () => {
        batchNo += 1;
        return JSON.stringify({ "0": `第${batchNo}批-0`, "1": `第${batchNo}批-1` });
      },
    },
  );
  assert.equal(multi.get("w1"), "第1批-0");
  assert.equal(multi.get("w2"), "第1批-1");
  assert.equal(multi.get("w3"), "第2批-0");
  assert.equal(batchNo, 2);
  console.log("(a2) PASS 多批结果均正确回填（每批 index 为批内序号）");

  // (b) 已有中文释义 → 完全不动，且不发起 LLM 调用
  let bCalled = 0;
  const b = await ensureChineseGloss([{ word: "abruptly", meaning: "突然地" }], {
    complete: async () => {
      bCalled += 1;
      return JSON.stringify({ "0": "不该出现" });
    },
  });
  assert.equal(b.size, 0);
  assert.equal(bCalled, 0, "已有中文不应触发 LLM 调用");
  console.log("(b) PASS 已有中文释义未被触碰、LLM 未被调用");

  // (c) LLM 抛错 → 返回空、不抛异常
  await assert.doesNotReject(async () => {
    const c = await ensureChineseGloss(
      [{ word: "abruptly", meaning: "in a sudden way" }],
      {
        complete: async () => {
          throw new Error("network down");
        },
      },
    );
    assert.equal(c.size, 0);
  });
  console.log("(c) PASS LLM 抛错时静默降级");

  // (c2) 缺 LLM_API_KEY → 静默返回空、不抛异常
  const savedKey = process.env.LLM_API_KEY;
  delete process.env.LLM_API_KEY;
  await assert.doesNotReject(async () => {
    const c2 = await ensureChineseGloss([
      { word: "abruptly", meaning: "in a sudden way" },
    ]);
    assert.equal(c2.size, 0);
  });
  if (savedKey !== undefined) process.env.LLM_API_KEY = savedKey;
  console.log("(c2) PASS 缺 key 时静默降级");

  // 容错：markdown 围栏 / 夹杂文字 / 非 JSON / 英文回显
  const fenced = await ensureChineseGloss([{ word: "x", meaning: "y" }], {
    complete: async () => '```json\n{"0":"测试词"}\n```',
  });
  assert.equal(fenced.get("x"), "测试词");
  const noisy = await ensureChineseGloss([{ word: "x", meaning: "y" }], {
    complete: async () => '好的：{"0":"噪音后" } 完毕',
  });
  assert.equal(noisy.get("x"), "噪音后");
  const broken = await ensureChineseGloss([{ word: "x", meaning: "y" }], {
    complete: async () => "not json at all",
  });
  assert.equal(broken.size, 0);
  const echo = await ensureChineseGloss([{ word: "x", meaning: "y" }], {
    complete: async () => JSON.stringify({ "0": "x" }),
  });
  assert.equal(echo.size, 0);
  console.log("PASS 围栏/夹杂文字可解析，非 JSON 与英文回显被丢弃");

  // resolveStoredMeaning：「永不覆盖已有内容」
  assert.equal(
    resolveStoredMeaning("已有中文", "english", "新中文"),
    "已有中文",
    "已有内容必须原样保留",
  );
  assert.equal(resolveStoredMeaning("", "english def", "突然地"), "突然地");
  assert.equal(
    resolveStoredMeaning("", "english def", ""),
    "english def",
    "LLM 失败时保留英文原文",
  );
  assert.equal(resolveStoredMeaning("", "中文原文", "gloss"), "中文原文");
  assert.equal(resolveStoredMeaning("", "", ""), "");
  console.log("PASS 合并语义：已有释义不被覆盖，失败时保留原文");

  console.log("\nALL PASS");
}

main().catch((err) => {
  console.error("FAIL", err);
  process.exit(1);
});
