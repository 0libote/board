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
        let mut boards: Vec<Board> = serde_json::from_str(&projects)?;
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
                json!({"name":"My board","key":"TASK","next":1,"items":[],"modules":[],"labels":[],"lanes":["Backlog","In progress","In review","Done"]}),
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
    let mut demo: Board = serde_json::from_str(include_str!("demo.json"))?;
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
            (&mut board.labels, &source.labels),
            (&mut board.modules, &source.modules),
        ] {
            for name in extra {
                if !list.contains(name) {
                    list.push(name.clone())
                }
            }
        }
        if let Some(colors) = &source.label_colors {
            let target = board.label_colors.get_or_insert_with(HashMap::new);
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
