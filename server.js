import { createServer } from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { join, extname } from "node:path";
import { createHash, timingSafeEqual } from "node:crypto";
import { workspace } from "./workspace.js";

const {
  DATA_DIR = "data",
  BOARD_PASSWORD,
  HOST = "127.0.0.1",
  PORT = 8080,
} = process.env;
if (HOST !== "127.0.0.1" && !BOARD_PASSWORD)
  throw Error("Set BOARD_PASSWORD for network access");
mkdirSync(DATA_DIR, { recursive: true });
const store = workspace(join(DATA_DIR, "board.sqlite"));
const hash = (value) => createHash("sha256").update(value).digest();
const expected = hash(
  "Basic " + Buffer.from("board:" + BOARD_PASSWORD).toString("base64"),
);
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
    "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  );
  try {
    if (req.url === "/health") return send(200, "ok");
    if (
      BOARD_PASSWORD &&
      !timingSafeEqual(expected, hash(req.headers.authorization || ""))
    ) {
      res.setHeader("WWW-Authenticate", 'Basic realm="Board", charset="UTF-8"');
      return send(401);
    }
    const path = req.url.split("?")[0];
    if (path === "/api/workspace") {
      res.setHeader("Content-Type", "application/json");
      if (req.method === "GET") return send(200, JSON.stringify(store.read()));
      if (
        req.method !== "PUT" ||
        req.headers["content-type"] !== "application/json"
      )
        return send(400);
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 5100000) return send(413);
        chunks.push(chunk);
      }
      return send(store.save(JSON.parse(Buffer.concat(chunks).toString())));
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
    if (e instanceof SyntaxError) return send(400);
    if (e.code === "ENOENT") return send(404);
    console.error(e);
    send(500);
  }
}).listen(Number(PORT), HOST, () =>
  console.log("Board listening on", HOST, PORT),
);
