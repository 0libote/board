use anyhow::Result;
use chrono::{NaiveDate, Utc};
use rusqlite::Connection;
use std::{
    fs,
    path::{Path, PathBuf},
};

pub(super) fn snapshot(db: &Connection, path: &Path, name: &str) -> Result<PathBuf> {
    let dir = path.with_file_name("backups");
    fs::create_dir_all(&dir)?;
    let dest = dir.join(name);
    if !dest.try_exists()? {
        let tmp = dir.join(format!(".{:016x}.tmp", rand::random::<u64>()));
        let mut opts = fs::OpenOptions::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        opts.create_new(true).write(true).open(&tmp)?;
        let result = db.backup("main", &tmp, None).and_then(|_| {
            let copy = Connection::open(&tmp)?;
            copy.pragma_update(None, "journal_mode", "DELETE")
        });
        if let Err(e) = result {
            let _ = fs::remove_file(tmp);
            return Err(e.into());
        }
        fs::rename(tmp, dest)?;
    }
    Ok(dir)
}

pub fn backup(db: &Connection, path: &Path) -> Result<()> {
    let dir = snapshot(
        db,
        path,
        &format!("board-{}.sqlite", Utc::now().date_naive()),
    )?;
    let mut copies = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name();
        let Some(day) = name
            .to_str()
            .and_then(|s| s.strip_prefix("board-"))
            .and_then(|s| s.strip_suffix(".sqlite"))
        else {
            continue;
        };
        if day.len() == 10 && day.parse::<NaiveDate>().is_ok() && entry.file_type()?.is_file() {
            copies.push(entry.path());
        }
    }
    copies.sort();
    for file in copies.iter().rev().skip(7) {
        fs::remove_file(file)?;
    }
    Ok(())
}

pub fn export(path: &Path, mut output: impl std::io::Write) -> Result<()> {
    let db = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let tmp = tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
    db.backup("main", tmp.path(), None)?;
    Connection::open(tmp.path())?.pragma_update(None, "journal_mode", "DELETE")?;
    std::io::copy(&mut tmp.reopen()?, &mut output)?;
    Ok(())
}

pub fn restore(path: &Path, mut input: impl std::io::Read) -> Result<()> {
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
    std::io::copy(&mut input, &mut tmp)?;
    let source = Connection::open(tmp.path())?;
    let integrity: String = source.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
    anyhow::ensure!(integrity == "ok", "Invalid SQLite backup");
    let version: i64 = source.pragma_query_value(None, "user_version", |r| r.get(0))?;
    match version {
        1..=4 => {
            super::migrate::tags(&source)?;
            super::migrate::remove_field_history(&source)?;
            source.pragma_update(None, "user_version", 5)?;
        }
        5 => anyhow::ensure!(
            super::read(&source)?.projects[0].valid(),
            "Invalid Board backup"
        ),
        0 if source.table_exists(None, "workspace")? => {}
        _ => anyhow::bail!("Not a supported Board database"),
    }
    if path.exists() {
        snapshot(
            &Connection::open(path)?,
            path,
            &format!(
                "before-restore-{}.sqlite",
                Utc::now().timestamp_nanos_opt().unwrap()
            ),
        )?;
    }
    source.backup("main", path, None)?;
    Ok(())
}
