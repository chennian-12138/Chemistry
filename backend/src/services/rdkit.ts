interface MatchResult {
  smarts: string;
  match_count: number;
  matches: number[][];
  atom_indices: number[];
  matched: boolean;
}

export interface PredictResult {
  productSets: string[][];
  error?: string | null;
  diagnostics?: string[];
  unmatchedReactants?: number[];
}

export class RDKitServiceError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function requestRDKit<T>(route: string, body: object): Promise<T> {
  const baseUrl = process.env.PYTHON_URL || "http://127.0.0.1:5000";
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(25_000),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new RDKitServiceError("计算超时，请简化结构后重试。", 504);
    }
    throw new RDKitServiceError("化学计算服务暂时无法连接，请稍后重试。", 502);
  }

  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 400 && typeof result?.detail === "string") {
      throw new RDKitServiceError(result.detail, 400);
    }
    throw new RDKitServiceError("化学计算服务处理失败，请稍后重试。", 502);
  }
  if (result === null) {
    throw new RDKitServiceError("化学计算服务返回了无效结果，请稍后重试。", 502);
  }
  return result as T;
}

export function matchSmartsPattern(smarts: string, molBlock: string) {
  return requestRDKit<MatchResult>("match-smarts", { smarts, molBlock });
}

export function molBlockToSmiles(molBlock: string) {
  return requestRDKit<{ smiles: string }>("molblock-to-smiles", { molBlock });
}

/** matched[i][j] 表示第 i 个模式是否匹配第 j 个分子。 */
export async function matchSmartsBatch(
  smartsList: string[],
  molBlocks: string[],
): Promise<boolean[][]> {
  const result = await requestRDKit<{ matched: boolean[][] }>(
    "match-smarts-batch",
    { smartsList, molBlocks },
  );
  return result.matched;
}

export function predictProducts(
  reactionSmarts: string,
  structures: { smilesList: string[] } | { molBlocks: string[] },
) {
  return requestRDKit<PredictResult>("predict-products", { reactionSmarts, ...structures });
}
