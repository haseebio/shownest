import { createServer } from "node:http";
import { createApp } from "./app.js";
import { config } from "./config.js";
import { migrate } from "./db/migrate.js";
import { initMongo } from "./mongo/activity.js";
import { initRealtime } from "./realtime/socket.js";

async function main() {
  await migrate();
  const server = createServer(createApp());
  initRealtime(server);
  initMongo();
  server.listen(config.PORT, () => {
    console.log(`api listening on :${config.PORT}`);
  });
}

main().catch((err) => {
  console.error("Failed to start api", err);
  process.exit(1);
});
