use anyhow::{Result, anyhow};
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use chrono::Utc;
use rand::{RngCore, rngs::OsRng};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    net::IpAddr,
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};
use subtle::ConstantTimeEq;

const LIFETIME: i64 = 30 * 86_400;

pub fn cookie(token: &str, secure: bool) -> String {
    let age = if token.is_empty() { 0 } else { LIFETIME };
    let suffix = if secure { "; Secure" } else { "" };
    format!("board_session={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={age}{suffix}")
}

pub fn status(db: &Connection, token: &str) -> Result<Value> {
    let mut query = db.prepare_cached(
        "SELECT username, EXISTS(SELECT 1 FROM sessions WHERE hash=? AND expires>?)
         FROM owner WHERE id=1",
    )?;
    Ok(query
        .query_row(
            params![digest(token), Utc::now().timestamp_millis()],
            |row| {
                Ok(if row.get::<_, bool>(1)? {
                    json!({"username": row.get::<_,String>(0)?})
                } else {
                    json!({"setup":false})
                })
            },
        )
        .optional()?
        .unwrap_or_else(|| json!({"setup":true})))
}

pub(crate) fn digest(token: &str) -> [u8; 32] {
    Sha256::digest(token.as_bytes()).into()
}

pub fn logout(db: &Connection, token: &str) -> Result<()> {
    db.execute("DELETE FROM sessions WHERE hash=?", [digest(token)])?;
    Ok(())
}

#[derive(Default)]
struct Limits {
    attempts: HashMap<IpAddr, (Instant, u8)>,
    active: u8,
}

impl Limits {
    fn admit(&mut self, address: IpAddr, now: Instant) -> bool {
        self.attempts.retain(|_, (until, _)| *until > now);
        if self.active >= 2 {
            return false;
        }
        let (_, count) = self
            .attempts
            .entry(address)
            .or_insert((now + Duration::from_secs(60), 0));
        if *count >= 10 {
            return false;
        }
        *count += 1;
        self.active += 1;
        true
    }
}

static LIMITS: LazyLock<Mutex<Limits>> = LazyLock::new(Mutex::default);

struct Attempt;
impl Drop for Attempt {
    fn drop(&mut self) {
        LIMITS.lock().unwrap().active -= 1;
    }
}

struct Owner {
    username: String,
    salt: String,
    hash: Vec<u8>,
}

impl Owner {
    fn matches(&self, password: &str) -> Result<bool> {
        if self.salt == "argon2id" {
            let hash = PasswordHash::new(std::str::from_utf8(&self.hash)?)
                .map_err(|e| anyhow!("invalid stored password hash: {e}"))?;
            return Ok(Argon2::default()
                .verify_password(password.as_bytes(), &hash)
                .is_ok());
        }
        // The Node server passed the salt's hex text to scrypt as UTF-8.
        let mut candidate = [0u8; 64];
        let params = scrypt::Params::new(15, 8, 3, 64).map_err(|e| anyhow!("{e}"))?;
        scrypt::scrypt(
            password.as_bytes(),
            self.salt.as_bytes(),
            &params,
            &mut candidate,
        )
        .map_err(|e| anyhow!("{e}"))?;
        Ok(candidate.ct_eq(&self.hash).into())
    }
}

pub fn authenticate(
    db: &Mutex<Connection>,
    action: &str,
    body: Value,
    address: IpAddr,
) -> Result<(u16, Option<String>)> {
    let owner = db
        .lock()
        .unwrap()
        .query_row(
            "SELECT username,salt,password_hash FROM owner WHERE id=1",
            [],
            |row| {
                Ok(Owner {
                    username: row.get(0)?,
                    salt: row.get(1)?,
                    hash: row.get(2)?,
                })
            },
        )
        .optional()?;
    match (action, owner.is_some()) {
        ("setup", false) | ("login", true) => {}
        _ => return Ok((409, None)),
    }
    let username = body["username"].as_str().unwrap_or_default().trim();
    let password = body["password"].as_str().unwrap_or_default();
    if !(1..=48).contains(&username.encode_utf16().count())
        || !(1..=256).contains(&password.encode_utf16().count())
    {
        return Ok((422, None));
    }
    if !LIMITS.lock().unwrap().admit(address, Instant::now()) {
        return Ok((429, None));
    }
    let _attempt = Attempt;
    if let Some(user) = &owner
        && (!user.matches(password)? || user.username != username)
    {
        return Ok((401, None));
    }
    let new_hash = if owner.as_ref().is_none_or(|user| user.salt != "argon2id") {
        let salt = SaltString::generate(&mut OsRng);
        Some(
            Argon2::default()
                .hash_password(password.as_bytes(), &salt)
                .map_err(|e| anyhow!("{e}"))?
                .to_string()
                .into_bytes(),
        )
    } else {
        None
    };
    let mut random = [0u8; 32];
    OsRng.fill_bytes(&mut random);
    let token = hex::encode(random);
    let now = Utc::now().timestamp_millis();
    let mut conn = db.lock().unwrap();
    let tx = conn.transaction()?;
    if let Some(hash) = new_hash {
        if owner.is_some() {
            tx.execute(
                "UPDATE owner SET salt='argon2id',password_hash=? WHERE id=1",
                [hash],
            )?;
        } else if tx.execute(
            "INSERT OR IGNORE INTO owner(id,username,salt,password_hash) VALUES(1,?,'argon2id',?)",
            params![username, hash],
        )? == 0
        {
            return Ok((409, None));
        }
    }
    tx.execute("DELETE FROM sessions WHERE expires<=?", [now])?;
    tx.execute(
        "INSERT INTO sessions(hash,expires) VALUES(?,?)",
        params![digest(&token), now + LIFETIME * 1000],
    )?;
    tx.commit()?;
    LIMITS.lock().unwrap().attempts.remove(&address);
    Ok((204, Some(token)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limits_per_address_and_total_concurrency() {
        let mut limits = Limits::default();
        let now = Instant::now();
        let ip = IpAddr::from([127, 0, 0, 1]);
        for _ in 0..10 {
            assert!(limits.admit(ip, now));
            limits.active -= 1;
        }
        assert!(!limits.admit(ip, now));
        assert!(limits.admit(IpAddr::from([127, 0, 0, 2]), now));
        let later = now + Duration::from_secs(60);
        assert!(limits.admit(ip, later));
        assert!(!limits.admit(ip, later));
    }

    #[test]
    fn registration_sessions_and_legacy_upgrade() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("board.sqlite");
        let db = Mutex::new(crate::store::open(&path)?);
        let ip = IpAddr::from([127, 0, 0, 3]);
        let creds = json!({"username":"Taylor","password":"7"});
        assert_eq!(status(&db.lock().unwrap(), "")?, json!({"setup":true}));
        assert_eq!(
            authenticate(&db, "setup", json!({"username":"Taylor","password":""}), ip)?.0,
            422
        );
        let mut codes = std::thread::scope(|scope| {
            let first = scope.spawn(|| authenticate(&db, "setup", creds.clone(), ip).unwrap());
            let second = authenticate(&db, "setup", creds.clone(), ip).unwrap();
            [first.join().unwrap(), second]
        });
        codes.sort();
        assert_eq!([codes[0].0, codes[1].0], [204, 409]);
        let token = codes[0].1.take().unwrap();
        assert_eq!(token.len(), 64);
        assert!(
            cookie(&token, true).ends_with("HttpOnly; SameSite=Strict; Max-Age=2592000; Secure")
        );
        drop(db);
        let db = Mutex::new(crate::store::open(&path)?);
        assert_eq!(
            status(&db.lock().unwrap(), &token)?,
            json!({"username":"Taylor"})
        );
        logout(&db.lock().unwrap(), &token)?;
        assert_eq!(status(&db.lock().unwrap(), &token)?, json!({"setup":false}));
        assert_eq!(
            authenticate(
                &db,
                "login",
                json!({"username":"Taylor","password":"wrong"}),
                ip
            )?
            .0,
            401
        );
        let session = authenticate(&db, "login", creds.clone(), ip)?.1.unwrap();
        assert_ne!(session, token);
        db.lock()
            .unwrap()
            .execute("UPDATE sessions SET expires=0", [])?;
        assert_eq!(
            status(&db.lock().unwrap(), &session)?,
            json!({"setup":false})
        );
        let legacy = hex::decode(
            "be624bce78861fcead64d619f85bdf0e65538e8d58802ca56a1d7d656832567b685ff2a1afe68a4485f0722a3a6f807f5b1b15d9a23ff28c47a6ef837c817351",
        )?;
        db.lock().unwrap().execute(
            "UPDATE owner SET salt='board-old-salt',password_hash=?",
            [legacy],
        )?;
        assert_eq!(authenticate(&db, "login", creds, ip)?.0, 204);
        let hash: Vec<u8> =
            db.lock()
                .unwrap()
                .query_row("SELECT password_hash FROM owner", [], |row| row.get(0))?;
        assert!(hash.starts_with(b"$argon2id$"));
        Ok(())
    }
}
