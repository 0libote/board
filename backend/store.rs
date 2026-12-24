use std::{collections::HashMap, path::Path};

use anyhow::{Result, ensure};
use chrono::Utc;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde_json::{Value, json};

use crate::model::{Board, Task, TaskEdit, Workspace};

mod migrate;
mod snapshots;
pub use snapshots::{backup, export, restore};
#[cfg(test)]
mod tests;

const MAX_BYTES: usize = 5_000_000;

pub fn open(path: &Path) -> Result<Connection> {
    let mut db = Connection::open(path)?;
    let version: i64 = db.pragma_query_value(None, "user_version", |r| r.get(0))?;
    ensure!(
        (0..=5).contains(&version),
        "Unsupported Board database version {version}"
    );
    if version == 0 && db.table_exists(None, "workspace")? {
        snapshots::snapshot(&db, path, "pre-rust.sqlite")?;
    }
    if version == 1 {
        snapshots::snapshot(&db, path, "pre-tags.sqlite")?;
    }
    if version == 2 {
        snapshots::snapshot(&db, path, "pre-merged-tags.sqlite")?;
    }
    if matches!(version, 3 | 4) {
        snapshots::snapshot(&db, path, "pre-field-removal.sqlite")?;
    }
    db.pragma_update(None, "journal_mode", "WAL")?;
    db.pragma_update(None, "foreign_keys", true)?;
    if version < 5 {
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        match tx.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))? {
            0 => migrate::initialize(&tx)?,
            1..=4 => migrate::tags(&tx)?,
            _ => {}
        }
        migrate::remove_field_history(&tx)?;
        tx.pragma_update(None, "user_version", 5)?;
        tx.commit()?;
    }
    Ok(db)
}

fn metadata(db: &Connection) -> Result<(i64, Board, usize)> {
    let (revision, data, bytes): (i64, String, usize) = db.query_row(
        "SELECT revision, metadata, bytes FROM board WHERE id=1",
        [],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;
    Ok((revision, serde_json::from_str(&data)?, bytes))
}

pub fn revision(db: &Connection) -> Result<i64> {
    Ok(db
        .prepare_cached("SELECT revision FROM board WHERE id=1")?
        .query_row([], |row| row.get(0))?)
}

pub fn read(db: &Connection) -> Result<Workspace> {
    let (revision, mut board, _) = metadata(db)?;
    let mut stmt = db.prepare_cached("SELECT data FROM tasks ORDER BY position")?;
    for row in stmt.query_map([], |r| r.get::<_, String>(0))? {
        board.items.push(serde_json::from_str(&row?)?);
    }
    Ok(Workspace {
        revision,
        projects: vec![board],
    })
}

pub fn task(db: &Connection, id: i64) -> Result<Option<Task>> {
    let data: Option<String> = db
        .prepare_cached("SELECT data FROM tasks WHERE id=?")?
        .query_row([id], |r| r.get(0))
        .optional()?;
    Ok(data.map(|s| serde_json::from_str(&s)).transpose()?)
}

pub fn history(db: &Connection, key: &str, id: i64) -> Result<Value> {
    if metadata(db)?.1.key != key {
        return Ok(json!([]));
    }
    let mut stmt = db.prepare_cached(
        "SELECT at,changes FROM history WHERE project=? AND item=? ORDER BY revision DESC",
    )?;
    let mut events = Vec::new();
    for row in stmt.query_map(params![key, id], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
    })? {
        let (at, data) = row?;
        let changes: Value = serde_json::from_str(&data)?;
        events.push(json!({"at":at,"changes":changes}));
    }
    Ok(Value::Array(events))
}

fn record(
    db: &Connection,
    revision: i64,
    old: &Board,
    prior: Option<&Task>,
    board: &Board,
    item: &Task,
) -> Result<()> {
    let was_done = prior.is_some_and(|t| t.lane == old.done_lane());
    let done = item.lane == board.done_lane();
    if prior == Some(item) && done == was_done {
        return Ok(());
    }
    let mut changes = Vec::new();
    if let Some(before) = prior {
        if before.values != item.values {
            for field in board.fields.iter().chain(&item.fields) {
                let from = before.values.get(&field.id);
                let to = item.values.get(&field.id);
                if from != to {
                    changes.push(json!([
                        format!("field:{}", field.id),
                        from,
                        to,
                        field.label
                    ]));
                }
            }
        }
        let a = serde_json::to_value(before)?;
        let b = serde_json::to_value(item)?;
        for field in [
            "title",
            "notes",
            "lane",
            "tags",
            "priority",
            "module",
            "due",
            "archived",
            "pinned",
            "blockedBy",
        ] {
            if a[field] != b[field] {
                let default = match field {
                    "blockedBy" => json!([]),
                    _ => json!(false),
                };
                changes.push(json!([
                    field,
                    a.get(field).unwrap_or(&default),
                    b.get(field).unwrap_or(&default)
                ]));
            }
        }
    } else {
        changes.push(json!(["created", null, item.title]));
    }
    if done != was_done {
        changes.push(json!(["completed", was_done, done]));
    }
    if !changes.is_empty() {
        db.prepare_cached(
            "INSERT INTO history(project,item,revision,at,changes) VALUES(?,?,?,?,?)",
        )?
        .execute(params![
            board.key,
            item.id,
            revision,
            Utc::now().to_rfc3339(),
            serde_json::to_string(&changes)?
        ])?;
    }
    Ok(())
}

fn write_board(
    db: &Connection,
    mut board: Board,
    revision: i64,
    previous: Option<&Board>,
    bytes: usize,
) -> Result<()> {
    let items = std::mem::take(&mut board.items);
    let mut prior = HashMap::new();
    if let Some(old) = previous {
        for t in &old.items {
            prior.insert(t.id, t);
        }
    }
    let mut upsert = db.prepare_cached(
        "INSERT INTO tasks(id,position,data) VALUES(?,?,?)
         ON CONFLICT(id) DO UPDATE SET position=excluded.position,data=excluded.data",
    )?;
    for (index, item) in items.iter().enumerate() {
        let before = prior.remove(&item.id);
        if let Some(old) = previous {
            record(db, revision, old, before, &board, item)?;
        }
        if before != Some(item) {
            upsert.execute(params![item.id, index, serde_json::to_string(item)?])?;
        } else {
            db.prepare_cached("UPDATE tasks SET position=?1 WHERE id=?2 AND position<>?1")?
                .execute(params![index, item.id])?;
        }
    }
    for id in prior.keys() {
        db.execute("DELETE FROM tasks WHERE id=?", [id])?;
        db.execute(
            "DELETE FROM history WHERE project=? AND item=?",
            params![board.key, id],
        )?;
    }
    db.execute(
        "INSERT OR REPLACE INTO board(id,revision,metadata,bytes) VALUES(1,?,?,?)",
        params![revision, serde_json::to_string(&board)?, bytes],
    )?;
    Ok(())
}

pub fn save(db: &mut Connection, input: Workspace) -> Result<u16> {
    if input.revision < 0 || input.projects.len() != 1 || !input.projects[0].valid() {
        return Ok(422);
    }
    let bytes = serde_json::to_vec(&input.projects)?.len();
    if bytes > MAX_BYTES {
        return Ok(413);
    }
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let previous = read(&tx)?;
    if input.revision != previous.revision {
        return Ok(409);
    }
    let board = input.projects.into_iter().next().unwrap();
    if board.key != previous.projects[0].key {
        return Ok(422);
    }
    write_board(
        &tx,
        board,
        input.revision + 1,
        Some(&previous.projects[0]),
        bytes,
    )?;
    tx.commit()?;
    Ok(204)
}

pub fn write_task(
    db: &mut Connection,
    target: Option<i64>,
    input: TaskEdit,
    before: Option<i64>,
) -> Result<u16> {
    let id = target.unwrap_or(input.item.id);
    let item = input.item;
    if item.id != id || input.revision < 0 {
        return Ok(422);
    }
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let (revision, mut board, bytes) = metadata(&tx)?;
    if revision != input.revision {
        return Ok(409);
    }
    let prior = if target.is_some() {
        let Some(prior) = task(&tx, id)? else {
            return Ok(404);
        };
        Some(prior)
    } else {
        if board.next != id || id >= Board::MAX_SAFE_ID {
            return Ok(422);
        }
        board.next += 1;
        None
    };
    if !board.valid_task(&item) {
        return Ok(422);
    }
    let data = serde_json::to_string(&item)?;
    let size = if let Some(old) = &prior {
        bytes + data.len() - serde_json::to_vec(old)?.len()
    } else {
        let comma: bool = tx.query_row("SELECT EXISTS(SELECT 1 FROM tasks)", [], |r| r.get(0))?;
        bytes + data.len() + usize::from(comma) + board.next.to_string().len()
            - id.to_string().len()
    };
    if size > MAX_BYTES {
        return Ok(413);
    }
    if prior.as_ref().and_then(|p| p.blocked_by.as_ref()) != item.blocked_by.as_ref() {
        // The old graph is valid, so any new cycle must pass through this task.
        let invalid: bool = tx.query_row(
            "WITH RECURSIVE blockers(id) AS (
                SELECT value FROM json_each(?1,'$.blockedBy')
                UNION
                SELECT j.value FROM blockers b
                JOIN tasks t ON t.id=b.id, json_each(t.data,'$.blockedBy') j
            ) SELECT EXISTS(
                SELECT 1 FROM blockers b LEFT JOIN tasks t ON b.id=t.id
                WHERE t.id IS NULL OR b.id=?2
            )",
            params![data, id],
            |r| r.get(0),
        )?;
        if invalid {
            return Ok(422);
        }
    }
    record(&tx, revision + 1, &board, prior.as_ref(), &board, &item)?;
    if prior.is_some() {
        tx.execute("UPDATE tasks SET data=? WHERE id=?", params![data, id])?;
        if let Some(before) = before {
            if before == id {
                return Ok(422);
            }
            let position: i64 = if before == 0 {
                tx.query_row("SELECT max(position)+1 FROM tasks", [], |r| r.get(0))?
            } else {
                let Some(pos) = tx
                    .query_row("SELECT position FROM tasks WHERE id=?", [before], |r| {
                        r.get(0)
                    })
                    .optional()?
                else {
                    return Ok(422);
                };
                tx.execute(
                    "UPDATE tasks SET position=position+1 WHERE position>=?",
                    [pos],
                )?;
                pos
            };
            tx.execute(
                "UPDATE tasks SET position=? WHERE id=?",
                params![position, id],
            )?;
        }
        tx.execute(
            "UPDATE board SET revision=revision+1,bytes=? WHERE id=1",
            [size],
        )?;
    } else {
        tx.execute(
            "INSERT INTO tasks(id,position,data) SELECT ?,coalesce(min(position)-1,0),? FROM tasks",
            params![id, data],
        )?;
        tx.execute(
            "UPDATE board SET revision=revision+1,metadata=?,bytes=? WHERE id=1",
            params![serde_json::to_string(&board)?, size],
        )?;
    }
    tx.commit()?;
    Ok(204)
}

pub fn delete(db: &mut Connection, id: i64, revision: i64) -> Result<u16> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let (current, board, mut bytes) = metadata(&tx)?;
    if current != revision {
        return Ok(409);
    }
    let Some(old) = task(&tx, id)? else {
        return Ok(404);
    };
    tx.execute("DELETE FROM tasks WHERE id=?", [id])?;
    tx.execute(
        "DELETE FROM history WHERE project=? AND item=?",
        params![board.key, id],
    )?;
    let comma: bool = tx.query_row("SELECT EXISTS(SELECT 1 FROM tasks)", [], |r| r.get(0))?;
    bytes -= serde_json::to_vec(&old)?.len() + usize::from(comma);
    let linked=tx.prepare("SELECT data FROM tasks WHERE EXISTS (SELECT 1 FROM json_each(tasks.data,'$.blockedBy') WHERE value=?)")?
        .query_map([id],|r|r.get::<_,String>(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
    for raw in linked {
        let prior: Task = serde_json::from_str(&raw)?;
        let mut item = prior.clone();
        if let Some(links) = item.blocked_by.as_mut() {
            links.retain(|&link| link != id);
        }
        record(&tx, revision + 1, &board, Some(&prior), &board, &item)?;
        let data = serde_json::to_string(&item)?;
        bytes = bytes + data.len() - raw.len();
        tx.execute("UPDATE tasks SET data=? WHERE id=?", params![data, item.id])?;
    }
    tx.execute(
        "UPDATE board SET revision=revision+1,bytes=? WHERE id=1",
        [bytes],
    )?;
    tx.commit()?;
    Ok(204)
}
