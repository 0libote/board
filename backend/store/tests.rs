use super::*;
use tempfile::tempdir;

fn demo() -> Board {
    serde_json::from_str(include_str!("demo.json")).unwrap()
}

fn legacy(path: &Path, projects: &[Board]) -> Result<Connection> {
    let db = Connection::open(path)?;
    db.execute_batch("CREATE TABLE workspace(id INTEGER PRIMARY KEY, revision INTEGER, projects TEXT);
 CREATE TABLE history(project TEXT,item INTEGER,revision INTEGER,at TEXT,changes TEXT,PRIMARY KEY(project,item,revision));")?;
    db.execute(
        "INSERT INTO workspace VALUES(1,8,?)",
        [serde_json::to_string(projects)?],
    )?;
    Ok(db)
}

#[test]
fn migration_keeps_history_dependencies_and_archived_tasks() -> Result<()> {
    let dir = tempdir()?;
    let path = dir.path().join("board.sqlite");
    let mut active = demo();
    active.items[0].title = "Edited".into();
    let mut archived = active.clone();
    archived.key = "OLD".into();
    archived.archived = Some(true);
    archived.items[0].blocked_by = Some(vec![23]);
    let db = legacy(&path, &[active, archived])?;
    db.execute(
        "INSERT INTO history VALUES('OLD',24,7,'2026-02-13',?)",
        [json!([["blockedBy", [], [23]]]).to_string()],
    )?;
    drop(db);
    let db = open(&path)?;
    let state = read(&db)?;
    assert_eq!(state.revision, 9);
    assert_eq!(state.projects[0].items.len(), 26);
    let item = task(&db, 25)?.unwrap();
    assert_eq!(item.blocked_by, Some(vec![26]));
    assert!(item.archived);
    assert_eq!(
        history(&db, "PRO", 25)?[0]["changes"],
        json!([["blockedBy", [], [26]]])
    );
    assert_eq!(history(&db, "OLD", 24)?, json!([]));
    drop(db);
    assert_eq!(read(&open(&path)?)?, state);
    let copy = Connection::open(dir.path().join("backups/pre-rust.sqlite"))?;
    assert!(copy.table_exists(None, "workspace")?);
    Ok(())
}

#[test]
fn migration_skips_only_the_unchanged_demo() -> Result<()> {
    let dir = tempdir()?;
    let path = dir.path().join("board.sqlite");
    let mut template = demo();
    template.next += 1;
    let mut mine = template.clone();
    mine.key = "ME".into();
    mine.items.clear();
    let original = [template, mine.clone()];
    drop(legacy(&path, &original)?);
    let db = open(&path)?;
    assert_eq!(read(&db)?.projects, vec![mine]);
    let backup: String =
        db.query_row("SELECT projects FROM before_single_board", [], |r| r.get(0))?;
    assert_eq!(serde_json::from_str::<Vec<Board>>(&backup)?, original);
    Ok(())
}

#[test]
fn edit_checks_revision_and_only_touches_one_row() -> Result<()> {
    let dir = tempdir()?;
    let path = dir.path().join("board.sqlite");
    let board = demo();
    drop(legacy(&path, &[board])?);
    let mut db = open(&path)?;
    let mut item = task(&db, 24)?.unwrap();
    let old = item.title.clone();
    item.title = "Updated".into();
    item.lane = "Done".into();
    let patch = TaskEdit { revision: 8, item };
    let before = db.total_changes();
    assert_eq!(edit(&mut db, 24, patch.clone())?, 204);
    assert_eq!(db.total_changes() - before, 3);
    assert_eq!(edit(&mut db, 24, patch)?, 409);
    drop(db);
    let mut db = open(&path)?;
    assert_eq!(
        history(&db, "PRO", 24)?[0]["changes"],
        json!([
            ["title", old, "Updated"],
            ["lane", "Backlog", "Done"],
            ["completed", false, true]
        ])
    );
    let mut state = read(&db)?;
    state.projects[0].items.remove(0);
    assert_eq!(save(&mut db, state.clone())?, 204);
    assert_eq!(save(&mut db, state)?, 409);
    assert_eq!(history(&db, "PRO", 24)?, json!([]));
    Ok(())
}

#[test]
fn rejects_cycles_and_missing_dependencies_atomically() -> Result<()> {
    let dir = tempdir()?;
    let path = dir.path().join("board.sqlite");
    let mut board = demo();
    board.items[0].blocked_by = Some(vec![23]);
    board.items[1].blocked_by = Some(vec![22]);
    drop(legacy(&path, &[board])?);
    let mut db = open(&path)?;
    let original = read(&db)?;
    for id in [24, 1] {
        let mut state = original.clone();
        state.projects[0].items[2].blocked_by = Some(vec![id]);
        let item = state.projects[0].items[2].clone();
        assert_eq!(edit(&mut db, 22, TaskEdit { revision: 8, item })?, 422);
        assert_eq!(save(&mut db, state)?, 422);
        assert_eq!(read(&db)?, original);
    }
    let mut item = task(&db, 22)?.unwrap();
    item.blocked_by = Some(vec![21]);
    assert_eq!(edit(&mut db, 22, TaskEdit { revision: 8, item })?, 204);
    Ok(())
}

#[test]
fn invalid_bulk_saves_cannot_replace_the_board() -> Result<()> {
    let mut db = open(Path::new(":memory:"))?;
    let original = read(&db)?;
    assert_eq!(original.projects.len(), 1);
    assert!(original.projects[0].items.is_empty());
    let mut state = original.clone();
    state.projects[0] = demo();
    assert_eq!(save(&mut db, state.clone())?, 422);
    let board = &mut state.projects[0];
    board.key = "TASK".into();
    board.items[1].id = 24;
    assert_eq!(save(&mut db, state.clone())?, 422);
    let board = &mut state.projects[0];
    let mut item = board.items[0].clone();
    item.notes = "a".repeat(50000);
    board.next = 102;
    board.items = (1..=101).map(|id| Task { id, ..item.clone() }).collect();
    assert_eq!(save(&mut db, state)?, 413);
    assert_eq!(read(&db)?, original);
    Ok(())
}

#[test]
fn daily_backup_restores_wal_data_and_retains_seven_dates() -> Result<()> {
    let dir = tempdir()?;
    let path = dir.path().join("board.sqlite");
    let mut db = open(&path)?;
    let mut data = read(&db)?;
    data.projects[0].name = "New board".into();
    assert_eq!(save(&mut db, data)?, 204);
    let folder = dir.path().join("backups");
    std::fs::create_dir(&folder)?;
    for n in 1..=8 {
        std::fs::write(folder.join(format!("board-2000-01-0{n}.sqlite")), [])?;
    }
    backup(&db, &path)?;
    backup(&db, &path)?;
    assert_eq!(std::fs::read_dir(&folder)?.count(), 7);
    let copy = folder.join(format!("board-{}.sqlite", Utc::now().date_naive()));
    assert_eq!(read(&open(&copy)?)?, read(&db)?);
    Ok(())
}

#[test]
fn invalid_migration_preserves_the_original_database() -> Result<()> {
    let dir = tempdir()?;
    let path = dir.path().join("board.sqlite");
    let mut board = demo();
    board.items[0].blocked_by = Some(vec![24]);
    drop(legacy(&path, &[board])?);
    assert!(open(&path).is_err());
    let db = Connection::open(&path)?;
    assert!(db.table_exists(None, "workspace")?);
    assert!(!db.table_exists(None, "tasks")?);
    assert_eq!(
        db.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))?,
        0
    );
    Ok(())
}

#[test]
fn create_move_and_delete_preserve_size_order_and_links() -> Result<()> {
    let mut db = open(Path::new(":memory:"))?;
    let mut item = demo().items[0].clone();
    item.module.clear();
    item.labels.clear();
    for id in 1..=10 {
        item.id = id;
        if id == 10 {
            item.blocked_by = Some(vec![1]);
        }
        let input = TaskEdit {
            revision: id - 1,
            item: item.clone(),
        };
        assert_eq!(write_task(&mut db, None, input.clone(), None)?, 204);
        assert_eq!(write_task(&mut db, None, input, None)?, 409);
    }
    let first = task(&db, 1)?.unwrap();
    assert_eq!(
        write_task(
            &mut db,
            Some(1),
            TaskEdit {
                revision: 10,
                item: first
            },
            Some(10)
        )?,
        204
    );
    assert_eq!(read(&db)?.projects[0].items[0].id, 1);
    assert_eq!(delete(&mut db, 1, 10)?, 409);
    assert_eq!(delete(&mut db, 1, 11)?, 204);
    assert!(task(&db, 1)?.is_none());
    assert_eq!(task(&db, 10)?.unwrap().blocked_by, Some(vec![]));
    assert_eq!(history(&db, "TASK", 1)?, json!([]));
    assert_eq!(
        metadata(&db)?.2,
        serde_json::to_vec(&read(&db)?.projects)?.len()
    );
    Ok(())
}

fn edit(db: &mut Connection, id: i64, input: TaskEdit) -> Result<u16> {
    write_task(db, Some(id), input, None)
}

#[test]
fn manual_snapshot_round_trip_and_invalid_restore() -> Result<()> {
    let dir = tempdir()?;
    let path = dir.path().join("board.sqlite");
    let mut db = open(&path)?;
    let mut original = read(&db)?;
    let mut bytes = vec![];
    export(&path, &mut bytes)?;
    original.projects[0].name = "Changed".into();
    save(&mut db, original)?;
    drop(db);
    assert!(restore(&path, &b"invalid"[..]).is_err());
    assert_eq!(read(&open(&path)?)?.projects[0].name, "Changed");
    restore(&path, bytes.as_slice())?;
    assert_eq!(read(&open(&path)?)?.projects[0].name, "My board");
    Ok(())
}

#[test]
fn single_archived_board_reopens_without_unarchiving_cards() -> Result<()> {
    let dir = tempdir()?;
    let path = dir.path().join("board.sqlite");
    let mut board = demo();
    board.archived = Some(true);
    board.items[0].archived = true;
    drop(legacy(&path, &[board.clone()])?);
    let mut db = open(&path)?;
    board.archived = None;
    let state = read(&db)?;
    assert_eq!(state.projects, vec![board]);
    assert_eq!(save(&mut db, state)?, 204);
    Ok(())
}

#[test]
fn oversized_legacy_counter_is_rebuilt_without_renumbering_cards() -> Result<()> {
    let dir = tempdir()?;
    let path = dir.path().join("board.sqlite");
    let mut board = demo();
    board.next = Board::MAX_SAFE_ID + 1;
    drop(legacy(&path, &[board.clone()])?);
    let state = read(&open(&path)?)?;
    assert_eq!(state.projects[0].items, board.items);
    assert_eq!(state.projects[0].next, 25);
    Ok(())
}

#[test]
fn card_types_must_be_known_unique_and_compatible() {
    let mut board = demo();
    let mut item = board.items[0].clone();
    assert!(board.valid_task(&item));
    item.extra_types = Some(vec!["Bug".into()]);
    assert!(board.valid_task(&item));
    board.options = Some(
        serde_json::from_value(json!({
            "types": ["Feature", "Bug"], "exclusiveTypes": ["Bug"],
            "start": "Backlog", "singular": "Card", "plural": "Cards",
            "priority": "Medium", "hidden": [], "template": "",
            "limits": {}, "colors": {}, "fields": []
        }))
        .unwrap(),
    );
    assert!(!board.valid_task(&item));
    item.extra_types = Some(vec!["Feature".into()]);
    assert!(!board.valid_task(&item));
    item.extra_types = Some(vec!["Unknown".into()]);
    assert!(!board.valid_task(&item));
    item.r#type = "Bug".into();
    item.extra_types = None;
    assert!(board.valid_task(&item));
}
