import { config } from "../config.js";
import { findUserByEmail } from "../auth/users.js";
import { pool } from "./pool.js";
import { migrate } from "./migrate.js";

// Usage: npm run seed -- <email of an existing user>
// Adds 3 fictional demo listings to that user's tenant. Safe to run twice.

const NOTE =
  "DEMO — fictional listing. Invented for testing. The name, price and details are not real.";

const DEMO_LISTINGS = [
  {
    title: "DEMO — Harbour Light Apartment",
    area: "Dubai Marina",
    type: "apartment",
    purpose: "buy",
    priceAed: 1_500_000,
    beds: 2,
    baths: 2,
    sizeSqft: 1100,
    status: "active",
    description: `${NOTE} Fictional two-bedroom apartment.`,
  },
  {
    title: "DEMO — Palm Courtyard Villa",
    area: "Arabian Ranches",
    type: "villa",
    purpose: "buy",
    priceAed: 4_500_000,
    beds: 4,
    baths: 5,
    sizeSqft: 3500,
    status: "active",
    description: `${NOTE} Fictional four-bedroom villa.`,
  },
  {
    title: "DEMO — Bayside Office Suite",
    area: "Business Bay",
    type: "office",
    purpose: "rent",
    priceAed: 90_000,
    beds: null,
    baths: 1,
    sizeSqft: 800,
    status: "draft",
    description: `${NOTE} Fictional office. The price is a fictional yearly rent.`,
  },
] as const;

async function main() {
  if (config.NODE_ENV === "production") {
    throw new Error("Refusing to seed demo data when NODE_ENV=production");
  }
  const email = process.argv[2] ?? process.env.SEED_USER_EMAIL;
  if (!email) {
    throw new Error("Usage: npm run seed -- <email of an existing user>");
  }

  await migrate();
  const user = await findUserByEmail(email.trim().toLowerCase());
  if (!user) {
    throw new Error(
      `No user with email ${email}. Sign up first, then run the seed.`,
    );
  }

  let added = 0;
  for (const l of DEMO_LISTINGS) {
    const res = await pool.query(
      `INSERT INTO listings
         (tenant_id, agent_id, title, area, city, type, purpose, price_aed, beds, baths,
          size_sqft, description, photos, status)
       SELECT $1, $2, $3, $4, 'Dubai', $5, $6, $7, $8, $9, $10, $11, '{}', $12
       WHERE NOT EXISTS (SELECT 1 FROM listings WHERE tenant_id = $1 AND title = $3)`,
      [
        user.tenant_id,
        user.id,
        l.title,
        l.area,
        l.type,
        l.purpose,
        l.priceAed,
        l.beds,
        l.baths,
        l.sizeSqft,
        l.description,
        l.status,
      ],
    );
    added += res.rowCount ?? 0;
  }

  const demo = await pool.query<{ title: string; status: string }>(
    "SELECT title, status FROM listings WHERE tenant_id = $1 AND title LIKE 'DEMO — %' ORDER BY title",
    [user.tenant_id],
  );
  console.log(
    `Seed done for ${user.email}: ${added} added, ${demo.rows.length} demo listings present.`,
  );
  for (const r of demo.rows) console.log(`  - ${r.title} [${r.status}]`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
