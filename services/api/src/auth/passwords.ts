import bcrypt from "bcryptjs";

const ROUNDS = 12;
// Compared against when the email is unknown, so timing does not reveal
// whether an account exists.
const DUMMY_HASH = bcrypt.hashSync("shownest-dummy-password", ROUNDS);

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, ROUNDS);
}

export async function verifyPassword(
  password: string,
  hash: string | null,
): Promise<boolean> {
  const matches = await bcrypt.compare(password, hash ?? DUMMY_HASH);
  return hash !== null && matches;
}
