export const ROLES = ["owner", "agent", "admin"] as const;
export type Role = (typeof ROLES)[number];
