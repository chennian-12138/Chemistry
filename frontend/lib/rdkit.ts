interface RDKitResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

interface ProductResult {
  productSets: string[][];
  error?: string | null;
  diagnostics?: string[];
  unmatchedReactants?: number[];
}

async function requestRDKit<T>(route: string, body: object, signal?: AbortSignal): Promise<RDKitResult<T>> {
  const timeout = AbortSignal.timeout(30_000);
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_BETTER_AUTH_URL}/api/rdkit/${route}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        body: JSON.stringify(body),
      },
    );
    return await response.json();
  } catch {
    return {
      success: false,
      error: timeout.aborted ? "计算超时，请重试。" : "无法获取化学计算结果，请重试。",
    };
  }
}

export function sameMolBlock(first: string, second: string | null | undefined): boolean {
  // The three MOL header lines can contain a timestamp generated on export.
  return first.split("\n").slice(3).join("\n") === second?.split("\n").slice(3).join("\n");
}

export function predictProducts(smart: string, molBlocks: string[], signal?: AbortSignal) {
  return requestRDKit<ProductResult>("predict-products", { smart, molBlocks }, signal);
}

export async function molBlockToSmiles(molBlock: string): Promise<string | null> {
  const result = await requestRDKit<{ smiles: string }>("molblock-to-smiles", { molBlock });
  return result.data?.smiles ?? null;
}
