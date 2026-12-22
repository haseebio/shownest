// Health endpoint. getQueueStatus is injected so tests need no Redis.
import { createServer } from "node:http";

export function createHealthServer(getQueueStatus) {
  return createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          status: "ok",
          service: "worker",
          phase: 3,
          queue: getQueueStatus(),
          polling: true,
        }),
      );
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not_found", message: "Route not found" }));
  });
}
