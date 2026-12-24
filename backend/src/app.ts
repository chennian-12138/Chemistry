import "../lib/env";
import express from "express";
import path from "node:path";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";
import { auth } from "../lib/auth";
import { prisma } from "../lib/prisma";
import reactionsRouter from "./routes/reactions";
import reviewRouter from "./routes/review";
import rdkitRouter from "./routes/rdkit";
import reactdicRouter from "./routes/reactdic";
import historyRouter from "./routes/history";
import avatarRouter from "./routes/avatar";
import analyticsRouter from "./routes/analytics";
import draftsRouter from "./routes/drafts";
import accountRouter from "./routes/account";
import papersRouter from "./routes/papers";
import chatRouter from "./routes/chat";
import chatByokRouter from "./routes/chat-byok";
import retroRouter from "./routes/retrosynthesis";
import adminRouter from "./routes/admin";
import feedbackRouter from "./routes/feedback";
import notificationsRouter from "./routes/notifications";
import wordsyncRouter from "./routes/wordsync";

const app = express();
const port = 8000;

// Add CORS middleware
app.use(
  cors({
    origin: process.env.FRONTEND_URL,
    credentials: true,
  }),
);

app.all("/api/auth/{*any}", toNodeHandler(auth));

// 部署探针同时检查应用账号能否访问新正文列和条件表。空库也能通过。
app.get("/api/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT r.content, r."contentText", r."schemaVersion", c.position
      FROM reaction r LEFT JOIN reaction_condition c ON c."reactionId" = r.id LIMIT 0`;
    res.sendStatus(200);
  } catch {
    res.sendStatus(503);
  }
});

// Mount express json middleware after Better Auth handler
// or only apply it to routes that don't interact with Better Auth
// limit：数据上传/逆合成路线携带分子结构数据，body-parser 默认 100kb 会 413
app.use(express.json({ limit: "5mb" }));
app.use("/api/reactions", reactionsRouter);
app.use("/api/review", reviewRouter);
app.use("/api/rdkit", rdkitRouter);
app.use("/api/reactdic", reactdicRouter);
app.use("/api/history", historyRouter);
app.use("/api/avatar", avatarRouter);
app.use("/api/analytics", analyticsRouter);
app.use("/api/drafts", draftsRouter);
app.use("/api/account", accountRouter);
app.use("/api/papers", papersRouter);
app.use("/api/chat/byok", chatByokRouter);
app.use("/api/chat", chatRouter);
app.use("/api/retro", retroRouter);
app.use("/api/admin", adminRouter);
app.use("/api/feedback", feedbackRouter);
app.use("/api/notifications", notificationsRouter);
// 文献生词同步中转：Zotero 推、手机拉（全局令牌认证，不走会话）
app.use("/api/wordsync", wordsyncRouter);

// 提供静态文件访问 (头像等)
app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));

app.listen(port, () => {
  console.log(`Better Auth app listening on port ${port}`);
});

app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});
