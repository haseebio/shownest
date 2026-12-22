import type { Role } from "../auth/roles.js";

declare global {
  namespace Express {
    interface Request {
      auth?: { userId: string; tenantId: string; role: Role };
    }
  }
}

export {};
