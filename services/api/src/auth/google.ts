import { OAuth2Client } from "google-auth-library";
import { config } from "../config.js";

export const GOOGLE_DISABLED_MESSAGE =
  "Google login is disabled. Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable it.";

export function googleEnabled(): boolean {
  return Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET);
}

function client(): OAuth2Client {
  return new OAuth2Client(
    config.GOOGLE_CLIENT_ID,
    config.GOOGLE_CLIENT_SECRET,
    config.GOOGLE_REDIRECT_URI,
  );
}

export function buildGoogleAuthUrl(state: string): string {
  return client().generateAuthUrl({
    scope: ["openid", "email", "profile"],
    state,
    access_type: "online",
    prompt: "select_account",
  });
}

export interface GoogleProfile {
  googleId: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

export async function exchangeGoogleCode(code: string): Promise<GoogleProfile> {
  const c = client();
  const { tokens } = await c.getToken(code);
  if (!tokens.id_token) throw new Error("Google did not return an id_token");
  const ticket = await c.verifyIdToken({
    idToken: tokens.id_token,
    audience: config.GOOGLE_CLIENT_ID,
  });
  const payload = ticket.getPayload();
  if (!payload?.sub || !payload.email)
    throw new Error("Google profile is missing sub or email");
  return {
    googleId: payload.sub,
    email: payload.email,
    emailVerified: payload.email_verified === true,
    name: payload.name ?? payload.email,
  };
}
