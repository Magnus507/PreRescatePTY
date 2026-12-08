// Test-only HTTPS server for the compiled Next application.
import { createServer } from "node:https";
import { readFileSync } from "node:fs";
import next from "next";

const hostname = "127.0.0.1";
const port = 3000;
const origin = "https://127.0.0.1:3000";
const db = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(db.hostname) ||
    db.pathname !== "/prerescate_e2e" ||
    process.env.NEXTAUTH_URL !== origin ||
    process.env.NEXT_PUBLIC_SITE_URL !== origin ||
    process.env.NODE_ENV !== "production") {
  throw new Error("Public audit requires the isolated loopback E2E environment");
}
const app = next({ dev: false, hostname, port });
await app.prepare();
const handle = app.getRequestHandler();
const server = createServer({
  key: readFileSync(process.argv[2]),
  cert: readFileSync(process.argv[3]),
}, (req, res) => {
  handle(req, res).catch(() => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});
server.listen(port, hostname);
