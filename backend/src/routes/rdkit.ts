import { Router, type Response } from "express";
import { matchSmartsPattern, molBlockToSmiles, predictProducts, RDKitServiceError } from "../services/rdkit";

const router = Router();

function sendFailure(res: Response, error: unknown) {
  if (error instanceof RDKitServiceError) {
    return res.status(error.status).json({ success: false, error: error.message });
  }
  console.error("RDKit 请求处理失败", error);
  return res.status(500).json({ success: false, error: "化学计算失败，请稍后重试。" });
}

router.post("/match-smarts", async (req, res) => {
  const { smarts, molBlock } = req.body ?? {};
  if (typeof smarts !== "string" || !smarts.trim() || typeof molBlock !== "string" || !molBlock.trim()) {
    return res.status(400).json({ success: false, error: "请提供 SMARTS 模式和分子结构。" });
  }

  try {
    return res.json({ success: true, data: await matchSmartsPattern(smarts, molBlock) });
  } catch (error) {
    return sendFailure(res, error);
  }
});

router.post("/predict-products", async (req, res) => {
  const { smart, mols, molBlocks } = req.body ?? {};
  const structures = molBlocks ?? mols;
  if (
    typeof smart !== "string" || !smart.trim() ||
    (mols !== undefined && molBlocks !== undefined) ||
    !Array.isArray(structures) || structures.some((value) => typeof value !== "string")
  ) {
    return res.status(400).json({ success: false, error: "请提供反应 SMARTS 和反应物结构列表。" });
  }

  try {
    const data = await predictProducts(
      smart,
      molBlocks === undefined ? { smilesList: structures } : { molBlocks: structures },
    );
    return res.json({ success: true, data });
  } catch (error) {
    return sendFailure(res, error);
  }
});

router.post("/molblock-to-smiles", async (req, res) => {
  const { molBlock } = req.body ?? {};
  if (typeof molBlock !== "string" || !molBlock.trim()) {
    return res.status(400).json({ success: false, error: "请提供分子结构。" });
  }

  try {
    return res.json({ success: true, data: await molBlockToSmiles(molBlock) });
  } catch (error) {
    return sendFailure(res, error);
  }
});

export default router;
