import express, { type NextFunction, type Request, type Response } from "express";
import cookieParser from "cookie-parser";
import multer from "multer";
import { ZodError } from "zod";
import { authRouter } from "./auth";
import { documentsRouter } from "./documents";
import { chatRouter } from "./chat";
import { AppError } from "./errors";
import { GeminiError } from "./llm";

export function createApp() {
  const app = express();
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.set("etag", false);
  // Every response is private user data: no browser, proxy or CDN may cache it.
  app.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.use("/api/auth", authRouter);
  app.use("/api/documents", documentsRouter);
  app.use("/api/chat", chatRouter);

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) return res.status(err.status).json({ error: err.message });
    if (err instanceof ZodError) return res.status(400).json({ error: err.issues[0]?.message ?? "Invalid input" });
    if (err instanceof GeminiError) {
      console.error(err.message);
      return res.status(503).json({ error: "The AI service is busy or unavailable right now. Please try again in a minute." });
    }
    if (err instanceof multer.MulterError) return res.status(400).json({ error: "File too large (max 15 MB)" });
    // Never log request bodies: they may contain document text or questions.
    console.error(err instanceof Error ? err.message : err);
    res.status(500).json({ error: "Something went wrong" });
  });
  return app;
}
