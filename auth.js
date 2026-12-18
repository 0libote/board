import { DatabaseSync } from "node:sqlite";
import { scrypt, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";

const derive = promisify(scrypt);
const digest = (value) => createHash("sha256").update(value).digest();
const random = () => randomBytes(32).toString("hex");
const lifetime = 30 * 86400;
const credentials = z.object({
  username: z.string().trim().min(1).max(48),
  password: z.string().min(12).max(256),
  setupKey: z.string().max(1024).optional(),
});

export function accounts(path, setupKey) {
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK(id=1),username TEXT NOT NULL,salt TEXT NOT NULL,password_hash BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions (hash BLOB PRIMARY KEY, expires INTEGER NOT NULL)`);
  const owner = () => db.prepare("SELECT * FROM owner WHERE id=1").get();
  const failures = new Map();
  let pending = 0;
  return {
    status(token) {
      const user = owner();
      if (!user) return { setup: true, protectedSetup: !!setupKey };
      const valid =
        token &&
        db
          .prepare("SELECT 1 FROM sessions WHERE hash=? AND expires>?")
          .get(digest(token), Date.now());
      return valid ? { username: user.username } : { setup: false };
    },
    async authenticate(action, body, address) {
      const user = owner();
      if ((action === "setup") === !!user) return { code: 409 };
      const parsed = credentials.safeParse(body);
      if (!parsed.success) return { code: 422 };
      const { username, password, setupKey: key } = parsed.data;
      const now = Date.now();
      for (const [ip, attempt] of failures)
        if (attempt.until <= now) failures.delete(ip);
      const attempt = failures.get(address) ?? { count: 0, until: now + 60000 };
      if (attempt.count >= 10 || pending >= 2) return { code: 429 };
      attempt.count++;
      failures.set(address, attempt);
      if (
        !user &&
        setupKey &&
        !timingSafeEqual(digest(key || ""), digest(setupKey))
      )
        return { code: 401 };
      pending++;
      try {
        const salt = user?.salt ?? random();
        const hash = await derive(password, salt, 64, {
          N: 32768,
          r: 8,
          p: 3,
          maxmem: 64 * 1024 * 1024,
        });
        if (user) {
          if (
            !timingSafeEqual(user.password_hash, hash) ||
            user.username !== username
          )
            return { code: 401 };
        } else if (
          !db
            .prepare("INSERT OR IGNORE INTO owner VALUES(1,?,?,?)")
            .run(username, salt, hash).changes
        )
          return { code: 409 };
        failures.delete(address);
        const token = random();
        db.prepare("DELETE FROM sessions WHERE expires<=?").run(Date.now());
        db.prepare("INSERT INTO sessions VALUES(?,?)").run(
          digest(token),
          Date.now() + lifetime * 1000,
        );
        return { code: 204, token };
      } finally {
        pending--;
      }
    },
    logout(token) {
      db.prepare("DELETE FROM sessions WHERE hash=?").run(digest(token));
    },
    close: () => db.close(),
  };
}
export function sessionCookie(token, secure) {
  return (
    "board_session=" +
    token +
    "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" +
    (token ? lifetime : 0) +
    (secure ? "; Secure" : "")
  );
}
