import { Router } from "express";
import { dashboardTrend } from "../services/statistics";

const router = Router();

router.get("/dashboard", async (req, res) => {
  try {
    res.json({ success: true, data: await dashboardTrend() });
  } catch (error: any) {
    console.error("Analytics fetch error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
