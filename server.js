import { createServer } from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { join, extname } from "node:path";
import { accounts, sessionCookie } from "./auth.js";
import { workspace } from "./workspace.js";

const { DATA_DIR = "data", HOST = "127.0.0.1", PORT = 8080 } = process.env;
mkdirSync(DATA_DIR, { recursive: true });
const pathToDb = join(DATA_DIR, "board.sqlite");
const auth = accounts(pathToDb);
const store = workspace(pathToDb);

async function readJson(req, limit) {
  if (req.headers["content-type"] !== "application/json")
    throw new SyntaxError();
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new RangeError();
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
};
createServer(async (req, res) => {
  const send = (code, body) => res.writeHead(code).end(body);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  );
  try {
    if (req.url === "/health") return send(200, "ok");
    const path = req.url.split("?")[0];
    if (path.startsWith("/api/")) {
      res.setHeader("Content-Type", "application/json");
      const token =
        req.headers.cookie?.match(
          /(?:^|; *)board_session=([a-f0-9]{64})(?:;|$)/,
        )?.[1] || "";
      const status = auth.status(token);
      if (path === "/api/session" && req.method === "GET")
        return send(200, JSON.stringify(status));
      if (req.headers["sec-fetch-site"] === "cross-site") return send(403);
      if (
        req.method === "POST" &&
        ["/api/setup", "/api/login", "/api/logout"].includes(path)
      ) {
        const body = await readJson(req, 8192);
        const secure =
          req.headers["x-forwarded-proto"] === "https" ||
          !!req.socket.encrypted;
        if (path === "/api/logout") {
          auth.logout(token);
          res.setHeader("Set-Cookie", sessionCookie("", secure));
          return send(204);
        }
        const result = await auth.authenticate(
          path.slice(5),
          body,
          req.socket.remoteAddress,
        );
        if (result.token)
          res.setHeader("Set-Cookie", sessionCookie(result.token, secure));
        return send(result.code);
      }
      if (!status.username) return send(401);
      const history = path.match(/^\/api\/history\/([A-Z0-9]{1,8})\/(\d+)$/);
      if (history && req.method === "GET")
        return send(
          200,
          JSON.stringify(store.history(history[1], Number(history[2]))),
        );
      if (path !== "/api/workspace") return send(404);
      if (req.method === "GET") return send(200, JSON.stringify(store.read()));
      if (req.method !== "PUT") return send(405);
      const input = await readJson(req, 5100000);
      if (!auth.status(token).username) return send(401);
      return send(store.save(input));
    }
    const file = path === "/" ? "/index.html" : path;
    if (
      !/^\/(assets\/[\w.-]+|index\.html)$/.test(file) ||
      !types[extname(file)]
    )
      return send(404);
    const body = readFileSync("dist" + file);
    res.setHeader("Content-Type", types[extname(file)]);
    send(200, body);
  } catch (e) {
    if (e instanceof RangeError) return send(413);
    if (e instanceof SyntaxError) return send(400);
    if (e.code === "ENOENT") return send(404);
    console.error(e);
    send(500);
  }
}).listen(Number(PORT), HOST, () =>
  console.log("Board listening on", HOST, PORT),
);
