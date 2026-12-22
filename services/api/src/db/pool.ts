import pg from "pg";
import { config } from "../config.js";

// bigint (type id 20) comes back as a string by default. AED prices fit safely in a JS number.
pg.types.setTypeParser(20, (value) => Number(value));

export const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  max: config.PG_POOL_MAX,
});
