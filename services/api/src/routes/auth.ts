import { randomBytes, timingSafeEqual } from "node:crypto";
import { Router, type Response } from "express";
import { z } from "zod";
import { config } from "../config.js";
import {
  GOOGLE_DISABLED_MESSAGE,
  buildGoogleAuthUrl,
  exchangeGoogleCode,
  googleEnabled,
} from "../auth/google.js";
import { hashPassword, verifyPassword } from "../auth/passwords.js";
import { ROLES } from "../auth/roles.js";
import {
  ACCESS_TOKEN_SECONDS,
  issueRefreshToken,
  revokeRefreshToken,
  rotateRefreshToken,
  signAccessToken,
} from "../auth/tokens.js";
import {
  EmailTakenError,
  createOwnerWithTenant,
  findUserByEmail,
  findUserByGoogleId,
  findUserById,
  toPublicUser,
  type UserRow,
} from "../auth/users.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import { authLimiter } from "../middleware/rateLimit.js";
import { recordAudit } from "../audit/log.js";
import { parse, wrap } from "./helpers.js";

export const authRouter = Router();

// bcrypt only uses the first 72 bytes, so longer passwords are rejected.
const passwordSchema = z
  .string()
  .min(8, "must be at least 8 characters")
  .refine(
    (p) => Buffer.byteLength(p, "utf8") <= 72,
    "must be at most 72 bytes",
  );

const signupSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email().max(254),
  password: passwordSchema,
  agencyName: z.string().trim().min(1).max(100).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(200),
});

const tokenSchema = z.object({ refreshToken: z.string().min(1).max(200) });

async function startSession(user: UserRow) {
  const accessToken = signAccessToken(user);
  const refreshToken = await issueRefreshToken(user.id);
  return {
    user: toPublicUser(user),
    accessToken,
    refreshToken,
    expiresIn: ACCESS_TOKEN_SECONDS,
  };
}

authRouter.post(
  "/signup",
  authLimiter,
  wrap(async (req, res) => {
    const input = parse(signupSchema, req.body);
    const passwordHash = await hashPassword(input.password);
    try {
      const user = await createOwnerWithTenant({
        name: input.name,
        email: input.email,
        passwordHash,
        tenantName: input.agencyName ?? `${input.name}'s agency`,
      });
      recordAudit({
        tenantId: user.tenant_id,
        actorUserId: user.id,
        action: "auth.signup",
        entity: "user",
        entityId: user.id,
        meta: { method: "password" },
      });
      res.status(201).json(await startSession(user));
    } catch (err) {
      if (err instanceof EmailTakenError) {
        throw new HttpError(
          409,
          "email_taken",
          "An account with this email already exists",
        );
      }
      throw err;
    }
  }),
);

authRouter.post(
  "/login",
  authLimiter,
  wrap(async (req, res) => {
    const input = parse(loginSchema, req.body);
    const user = await findUserByEmail(input.email);
    const ok = await verifyPassword(
      input.password,
      user?.password_hash ?? null,
    );
    if (!user || !ok) {
      throw new HttpError(
        401,
        "invalid_credentials",
        "Invalid email or password",
      );
    }
    res.json(await startSession(user));
  }),
);

authRouter.post(
  "/refresh",
  wrap(async (req, res) => {
    const { refreshToken } = parse(tokenSchema, req.body);
    const rotated = await rotateRefreshToken(refreshToken);
    if (!rotated) {
      throw new HttpError(
        401,
        "invalid_refresh_token",
        "Refresh token is invalid, expired or already used",
      );
    }
    const user = await findUserById(rotated.userId);
    if (!user) {
      throw new HttpError(
        401,
        "invalid_refresh_token",
        "Refresh token is invalid, expired or already used",
      );
    }
    res.json({
      accessToken: signAccessToken(user),
      refreshToken: rotated.refreshToken,
      expiresIn: ACCESS_TOKEN_SECONDS,
    });
  }),
);

authRouter.post(
  "/logout",
  wrap(async (req, res) => {
    const { refreshToken } = parse(tokenSchema, req.body);
    await revokeRefreshToken(refreshToken);
    res.status(204).end();
  }),
);

authRouter.get(
  "/me",
  requireAuth,
  requireRole(...ROLES),
  wrap(async (req, res) => {
    const user = await findUserById(req.auth!.userId);
    if (!user)
      throw new HttpError(401, "unauthorized", "User no longer exists");
    res.json({ user: toPublicUser(user) });
  }),
);

// ---- Google OAuth 2.0 (authorization code flow) ----

const STATE_COOKIE = "oauth_state";

authRouter.get("/google/status", (_req, res) => {
  const enabled = googleEnabled();
  res.json(
    enabled ? { enabled } : { enabled, message: GOOGLE_DISABLED_MESSAGE },
  );
});

function googleDisabled(res: Response): void {
  res
    .status(503)
    .json({ error: "google_not_configured", message: GOOGLE_DISABLED_MESSAGE });
}

authRouter.get("/google", (_req, res) => {
  if (!googleEnabled()) {
    googleDisabled(res);
    return;
  }
  const state = randomBytes(16).toString("hex");
  res.cookie(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.NODE_ENV === "production",
    maxAge: 10 * 60 * 1000,
    path: "/auth/google",
  });
  res.redirect(buildGoogleAuthUrl(state));
});

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function webError(res: Response, code: string): void {
  res.redirect(`${config.WEB_URL}/login?error=${encodeURIComponent(code)}`);
}

authRouter.get(
  "/google/callback",
  authLimiter,
  wrap(async (req, res) => {
    if (!googleEnabled()) {
      googleDisabled(res);
      return;
    }
    const cookieState = (req.cookies as Record<string, string | undefined>)[
      STATE_COOKIE
    ];
    res.clearCookie(STATE_COOKIE, { path: "/auth/google" });
    const { code, state, error } = req.query;
    if (typeof error === "string") {
      webError(res, "google_denied");
      return;
    }
    if (
      typeof code !== "string" ||
      typeof state !== "string" ||
      !cookieState ||
      !safeEqual(state, cookieState)
    ) {
      webError(res, "google_state_mismatch");
      return;
    }

    let user: UserRow | null;
    try {
      const profile = await exchangeGoogleCode(code);
      user = await findUserByGoogleId(profile.googleId);
      if (!user) {
        if (!profile.emailVerified) {
          webError(res, "google_email_unverified");
          return;
        }
        // No auto-linking: signup does not verify email ownership, so linking
        // Google to an existing password account would allow account takeover.
        if (await findUserByEmail(profile.email)) {
          webError(res, "account_exists_use_password");
          return;
        }
        user = await createOwnerWithTenant({
          name: profile.name,
          email: profile.email.toLowerCase(),
          googleId: profile.googleId,
          tenantName: `${profile.name}'s agency`,
        });
        recordAudit({
          tenantId: user.tenant_id,
          actorUserId: user.id,
          action: "auth.signup",
          entity: "user",
          entityId: user.id,
          meta: { method: "google" },
        });
      }
    } catch (err) {
      console.error("Google login failed", err);
      webError(res, "google_failed");
      return;
    }

    const session = await startSession(user);
    const fragment = new URLSearchParams({
      access_token: session.accessToken,
      refresh_token: session.refreshToken,
      expires_in: String(session.expiresIn),
    });
    res.redirect(`${config.WEB_URL}/auth/callback#${fragment.toString()}`);
  }),
);
