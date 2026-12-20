use super::*;
use chrono::NaiveDate;

pub(super) fn initialize(db: &Connection) -> Result<()> {
    db.execute_batch(include_str!("schema.sql"))?;
    let (revision, board) = if db.table_exists(None, "workspace")? {
        let (revision, projects): (i64, String) = db.query_row(
            "SELECT revision,projects FROM workspace WHERE id=1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        let projects: Vec<Value> = serde_json::from_str(&projects)?;
        let mut boards = projects
            .into_iter()
            .map(|project| upgrade(project, Some(db)))
            .collect::<Result<Vec<_>>>()?;
        for board in &mut boards {
            if board.next > Board::MAX_SAFE_ID {
                let last = board.items.iter().map(|item| item.id).max().unwrap_or(0);
                ensure!(
                    last < Board::MAX_SAFE_ID,
                    "Card IDs exceed the browser limit. Check backups/pre-rust.sqlite before recovery."
                );
                board.next = last + 1;
            }
        }
        if boards.len() == 1 {
            let mut board = boards.remove(0);
            // The single-board UI has no way to reopen an archived board.
            if board.archived == Some(true) {
                board.archived = None;
            }
            (revision, board)
        } else {
            db.execute_batch(
                "CREATE TABLE IF NOT EXISTS before_single_board AS SELECT * FROM workspace",
            )?;
            (revision + 1, consolidate(db, boards)?)
        }
    } else {
        (
            0,
            serde_json::from_value(
                json!({"name":"My board","key":"TASK","next":1,"items":[],"modules":[],"tags":Board::DEFAULT_TAGS,"lanes":["Backlog","In progress","In review","Done"]}),
            )?,
        )
    };
    ensure!(
        board.valid(),
        "Cannot migrate invalid board. Check backups/pre-rust.sqlite before recovery."
    );
    let bytes = serde_json::to_vec(&[&board])?.len();
    write_board(db, board, revision, None, bytes)?;
    db.execute_batch("DROP TABLE IF EXISTS workspace")?;
    Ok(())
}

fn untouched(db: &Connection, p: &Board) -> Result<bool> {
    if p.key != "PRO" || p.name != "Product Studio" {
        return Ok(false);
    }
    let Some(date) = p
        .items
        .first()
        .and_then(|i| i.due.parse::<NaiveDate>().ok())
    else {
        return Ok(false);
    };
    let mut demo = upgrade(serde_json::from_str(include_str!("demo.json"))?, None)?;
    demo.next = p.next;
    let anchor = demo.items[0].due.parse::<NaiveDate>()?;
    for t in &mut demo.items {
        if !t.due.is_empty() {
            let offset = t.due.parse::<NaiveDate>()? - anchor;
            let Some(shifted) = date.checked_add_signed(offset) else {
                return Ok(false);
            };
            t.due = shifted.to_string();
        }
    }
    Ok(*p == demo
        && !db
            .prepare("SELECT 1 FROM history WHERE project=?")?
            .exists([&p.key])?)
}

fn consolidate(db: &Connection, mut boards: Vec<Board>) -> Result<Board> {
    let mut active = None;
    for (index, b) in boards.iter().enumerate() {
        if !b.archived.unwrap_or(false) {
            active.get_or_insert(index);
            if !untouched(db, b)? {
                active = Some(index);
                break;
            }
        }
    }
    let mut board = boards.remove(active.ok_or_else(|| anyhow::anyhow!("No active board"))?);
    for source in boards {
        if untouched(db, &source)? {
            continue;
        }
        ensure!(
            !source.lanes.is_empty() && !board.lanes.is_empty(),
            "Missing columns during migration"
        );
        let mut ids = HashMap::new();
        for t in &source.items {
            ids.insert(t.id, board.next);
            board.next = board
                .next
                .checked_add(1)
                .ok_or_else(|| anyhow::anyhow!("Task id overflow"))?;
        }
        let done = board.done_lane().to_owned();
        let progress = board.progress_lane().to_owned();
        let remap = |name: &str| {
            if name == source.done_lane() {
                done.clone()
            } else if name == source.progress_lane() && !progress.is_empty() {
                progress.clone()
            } else {
                name.to_owned()
            }
        };
        for lane in &source.lanes {
            let name = remap(lane);
            if !board.lanes.contains(&name) {
                board.lanes.push(name)
            }
        }
        for (list, extra) in [
            (&mut board.tags, &source.tags),
            (&mut board.modules, &source.modules),
        ] {
            for name in extra {
                if !list.contains(name) {
                    list.push(name.clone())
                }
            }
        }
        if let Some(colors) = &source.tag_colors {
            let target = board.tag_colors.get_or_insert_with(HashMap::new);
            for (key, color) in colors {
                target.entry(key.clone()).or_insert_with(|| color.clone());
            }
        }
        for old in &source.items {
            let mut item = old.clone();
            item.id = ids[&old.id];
            item.archived |= source.archived.unwrap_or(false);
            item.lane = remap(&old.lane);
            if let Some(links) = &mut item.blocked_by {
                *links = links.iter().filter_map(|id| ids.get(id).copied()).collect();
            }
            let mut stmt = db.prepare_cached(
                "SELECT revision,at,changes FROM history WHERE project=? AND item=?",
            )?;
            let mut rows = stmt.query(params![source.key, old.id])?;
            while let Some(row) = rows.next()? {
                let mut changes: Vec<[Value; 3]> = serde_json::from_str(&row.get::<_, String>(2)?)?;
                for [field, a, b] in &mut changes {
                    for v in [a, b] {
                        if field == "lane"
                            && let Some(name) = v.as_str()
                        {
                            *v = json!(remap(name));
                        }
                        if field == "blockedBy"
                            && let Some(links) = v.as_array_mut()
                        {
                            *links = links
                                .iter()
                                .filter_map(|i| ids.get(&i.as_i64()?).map(|n| json!(n)))
                                .collect();
                        }
                    }
                }
                db.execute(
                    "INSERT INTO history(project,item,revision,at,changes) VALUES(?,?,?,?,?)",
                    params![
                        board.key,
                        item.id,
                        row.get::<_, i64>(0)?,
                        row.get::<_, String>(1)?,
                        serde_json::to_string(&changes)?
                    ],
                )?;
            }
            board.items.push(item);
        }
    }
    Ok(board)
}

fn combined(tags: &[Value], labels: &[Value]) -> Vec<Value> {
    let mut result = tags.to_vec();
    for label in labels {
        if !result.contains(label) {
            result.push(label.clone());
        }
    }
    result
}

// Walk backwards so restoring one old field also retains the other field at that revision.
fn merge_history(
    db: &Connection,
    key: &str,
    id: i64,
    mut tags: Vec<Value>,
    mut labels: Vec<Value>,
) -> Result<()> {
    let mut stmt = db.prepare_cached(
        "SELECT revision,changes FROM history WHERE project=? AND item=? ORDER BY revision DESC",
    )?;
    let rows = stmt
        .query_map(params![key, id], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for (revision, raw) in rows {
        let mut changes: Vec<[Value; 3]> = serde_json::from_str(&raw)?;
        let mut after = None;
        changes.retain(|[field, from, _]| {
            if !matches!(field.as_str(), Some("type" | "tags" | "labels")) {
                return true;
            }
            after.get_or_insert_with(|| combined(&tags, &labels));
            let previous = match from {
                Value::Array(list) => list.clone(),
                Value::String(_) => vec![from.clone()],
                _ => vec![],
            };
            if field == "labels" {
                labels = previous;
            } else {
                tags = previous;
            }
            false
        });
        if let Some(after) = after {
            changes.push([json!("tags"), json!(combined(&tags, &labels)), json!(after)]);
            db.prepare_cached(
                "UPDATE history SET changes=? WHERE project=? AND item=? AND revision=?",
            )?
            .execute(params![serde_json::to_string(&changes)?, key, id, revision])?;
        }
    }
    Ok(())
}

pub(super) fn upgrade(mut board: Value, db: Option<&Connection>) -> Result<Board> {
    if board.get("tags").is_some() {
        return Ok(serde_json::from_value(board)?);
    }
    let mut tags = board["options"]
        .get("tags")
        .or_else(|| board["options"].get("types"))
        .cloned()
        .unwrap_or_else(|| json!(Board::DEFAULT_TAGS));
    let names = tags
        .as_array_mut()
        .ok_or_else(|| anyhow::anyhow!("Invalid tags"))?;
    let mut colors = board["options"]["tagColors"]
        .as_object()
        .cloned()
        .unwrap_or_default();
    let palette = [
        "#9865eb", "#3595f6", "#13b697", "#ed9a31", "#ee75af", "#ef6065", "#839139",
    ];
    if let Some(labels) = board["labels"].as_array() {
        for (index, label) in labels.iter().enumerate() {
            let name = label
                .as_str()
                .ok_or_else(|| anyhow::anyhow!("Invalid label"))?;
            let exists = names.contains(label);
            if !exists {
                names.push(label.clone());
            }
            if let Some(color) = board["labelColors"].get(name) {
                colors.entry(name).or_insert_with(|| color.clone());
            } else if !exists {
                colors.insert(name.into(), json!(palette[index % palette.len()]));
            }
        }
    }
    board["tags"] = tags;
    board["tagColors"] = Value::Object(colors);
    if let Some(hidden) = board
        .get_mut("options")
        .and_then(|o| o.get_mut("hidden"))
        .and_then(Value::as_array_mut)
    {
        let hide =
            hidden.contains(&json!("Labels")) && hidden.iter().any(|v| v == "Tags" || v == "Type");
        hidden.retain(|v| v != "Labels" && v != "Tags" && v != "Type");
        if hide {
            hidden.push(json!("Tags"));
        }
    }
    let key = board["key"].as_str().unwrap_or_default().to_owned();
    if let Some(items) = board["items"].as_array_mut() {
        for item in items {
            let tags: Vec<Value> = if item.get("type").is_some() {
                let mut tags = vec![item["type"].take()];
                if let Some(extra) = item["extraTypes"].as_array_mut() {
                    tags.append(extra);
                }
                tags
            } else {
                serde_json::from_value(item["tags"].take())?
            };
            let labels = item["labels"].as_array().cloned().unwrap_or_default();
            item["tags"] = Value::Array(combined(&tags, &labels));
            if let Some(db) = db
                && let Some(id) = item["id"].as_i64()
            {
                merge_history(db, &key, id, tags, labels)?;
            }
        }
    }
    Ok(serde_json::from_value(board)?)
}

pub(super) fn tags(db: &Connection) -> Result<()> {
    let (revision, data): (i64, String) =
        db.query_row("SELECT revision, metadata FROM board WHERE id=1", [], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?;
    let mut raw: Value = serde_json::from_str(&data)?;
    let mut stmt = db.prepare("SELECT data FROM tasks ORDER BY position")?;
    let mut items = Vec::new();
    for row in stmt.query_map([], |r| r.get::<_, String>(0))? {
        items.push(serde_json::from_str(&row?)?);
    }
    raw["items"] = Value::Array(items);
    let board = upgrade(raw, Some(db))?;
    ensure!(board.valid(), "Invalid board during tag migration");
    let bytes = serde_json::to_vec(&[&board])?.len();
    write_board(db, board, revision, None, bytes)
}

pub(super) fn remove_field_history(db: &Connection) -> Result<()> {
    db.execute_batch(
        "UPDATE history SET changes = (
             SELECT json_group_array(json(value)) FROM json_each(history.changes)
             WHERE json_extract(value, '$[0]') <> 'values'
         ) WHERE EXISTS (
             SELECT 1 FROM json_each(history.changes) WHERE json_extract(value, '$[0]') = 'values'
         );
         DELETE FROM history WHERE changes = '[]';",
    )?;
    Ok(())
}
