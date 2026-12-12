import { Router, type Request, type Response, type NextFunction } from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { pool } from "./db";
import { env } from "./env";
import { AppError } from "./errors";

const COOKIE = "session";
const credentials = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AuthedRequest = Request<any> & { userId: string };

function setSession(res: Response, userId: string) {
  const token = jwt.sign({ sub: userId }, env.JWT_SECRET, { expiresIn: "7d" });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    maxAge: 7 * 24 * 3600 * 1000,
  });
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE];
  if (!token) throw new AppError(401, "Not signed in");
  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as { sub: string };
    (req as AuthedRequest).userId = payload.sub;
    next();
  } catch {
    throw new AppError(401, "Not signed in");
  }
}

export const authRouter = Router();

authRouter.post("/signup", async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  const hash = await bcrypt.hash(password, 12);
  const r = await pool.query(
    `INSERT INTO users (email, password_hash) VALUES ($1, $2)
     ON CONFLICT (email) DO NOTHING RETURNING id, email`,
    [email, hash],
  );
  if (!r.rows[0]) throw new AppError(409, "An account with this email already exists");
  setSession(res, r.rows[0].id);
  res.status(201).json({ user: r.rows[0] });
});

authRouter.post("/login", async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  const r = await pool.query(`SELECT id, email, password_hash FROM users WHERE email = $1`, [email]);
  const user = r.rows[0];
  const ok = user && (await bcrypt.compare(password, user.password_hash));
  if (!ok) throw new AppError(401, "Wrong email or password");
  setSession(res, user.id);
  res.json({ user: { id: user.id, email: user.email } });
});

authRouter.post("/logout", (_req, res) => {
  res.clearCookie(COOKIE);
  res.json({ ok: true });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const r = await pool.query(`SELECT id, email FROM users WHERE id = $1`, [(req as AuthedRequest).userId]);
  if (!r.rows[0]) throw new AppError(401, "Not signed in");
  res.json({ user: r.rows[0] });
});
