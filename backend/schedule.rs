use crate::{
    Db,
    model::{Board, Workspace},
    store,
};
use anyhow::{Result, bail};
use chrono::{DateTime, Utc};
use rusqlite::Connection;
use std::time::Duration;

const POLL: Duration = Duration::from_secs(1);
const MAX_CONFLICTS: usize = 8;

#[derive(Clone, Debug, PartialEq)]
struct Outcome {
    pub revision: i64,
    pub consumed: usize,
    pub moved: usize,
    pub next: Option<DateTime<Utc>>,
}

#[derive(Clone, Debug, Default)]
struct Cache {
    revision: Option<i64>,
    next: Option<DateTime<Utc>>,
}

impl Cache {
    fn wait(&self, now: DateTime<Utc>) -> Duration {
        if self.revision.is_none() {
            return Duration::ZERO;
        }
        match self.next {
            Some(at) => at
                .signed_duration_since(now)
                .to_std()
                .unwrap_or(Duration::ZERO)
                .min(POLL),
            None => POLL,
        }
    }

    fn refresh(&mut self, db: &mut Connection, now: DateTime<Utc>) -> Result<Outcome> {
        let revision = store::revision(db)?;
        let due = self.next.is_some_and(|at| at <= now);
        if self.revision == Some(revision) && !due {
            return Ok(Outcome {
                revision,
                consumed: 0,
                moved: 0,
                next: self.next,
            });
        }
        let outcome = run_once(db, now)?;
        self.revision = Some(outcome.revision);
        self.next = outcome.next;
        Ok(outcome)
    }
}

pub fn spawn(db: Db) {
    tokio::spawn(async move {
        let mut cache = Cache::default();
        loop {
            let wait = cache.wait(Utc::now());
            if !wait.is_zero() {
                tokio::time::sleep(wait).await;
            }
            let shared = db.clone();
            let mut next = cache.clone();
            let result = tokio::task::spawn_blocking(move || {
                let mut db = shared.lock().unwrap();
                next.refresh(&mut db, Utc::now()).map(|_| next)
            })
            .await;
            match result {
                Ok(Ok(updated)) => cache = updated,
                Ok(Err(error)) => {
                    eprintln!("Scheduled moves failed: {error}");
                    tokio::time::sleep(POLL).await;
                }
                Err(error) => {
                    eprintln!("Scheduled moves task failed: {error}");
                    tokio::time::sleep(POLL).await;
                }
            }
        }
    });
}

fn run_once(db: &mut Connection, now: DateTime<Utc>) -> Result<Outcome> {
    run_with(db, now, store::save)
}

fn run_with(
    db: &mut Connection,
    now: DateTime<Utc>,
    mut save: impl FnMut(&mut Connection, Workspace) -> Result<u16>,
) -> Result<Outcome> {
    let mut conflicts = 0;
    loop {
        let mut workspace = store::read(db)?;
        let revision = workspace.revision;
        let Some(board) = workspace.projects.first_mut() else {
            bail!("Workspace has no board");
        };
        let mut outcome = apply_moves(board, now, revision);
        if outcome.consumed == 0 {
            return Ok(outcome);
        }
        match save(db, workspace)? {
            204 => {
                outcome.revision += 1;
                return Ok(outcome);
            }
            409 => {
                conflicts += 1;
                if conflicts >= MAX_CONFLICTS {
                    bail!("Scheduled move conflicted too many times");
                }
            }
            status => bail!("Scheduled move save returned {status}"),
        }
    }
}

fn apply_moves(board: &mut Board, now: DateTime<Utc>, revision: i64) -> Outcome {
    let mut result = Outcome {
        revision,
        consumed: 0,
        moved: 0,
        next: None,
    };
    if board.archived == Some(true) {
        return result;
    }
    for task in &mut board.items {
        if task.archived || task.values.is_empty() {
            continue;
        }
        let mut due = Vec::new();
        for field in board.fields.iter().chain(&task.fields) {
            if field.kind != "move" || (!field.tag.is_empty() && !task.tags.contains(&field.tag)) {
                continue;
            }
            let Some(at) = task.values.get(&field.id).and_then(|v| due_at(v)) else {
                continue;
            };
            if at <= now {
                due.push((at, field));
            } else if result.next.is_none_or(|next| at < next) {
                result.next = Some(at);
            }
        }
        due.sort_by_key(|(at, _)| *at);
        for (_, field) in due {
            task.values.remove(&field.id);
            result.consumed += 1;
            if task.lane != field.lane {
                task.lane.clone_from(&field.lane);
                result.moved += 1;
            }
        }
    }
    result
}

fn due_at(value: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value)
        .ok()
        .map(|at| at.with_timezone(&Utc))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{CardField, Task};
    use std::collections::HashMap;
    use tempfile::tempdir;

    fn at(value: &str) -> DateTime<Utc> {
        due_at(value).unwrap()
    }

    fn field(id: &str, label: &str, tag: &str, lane: &str) -> CardField {
        CardField {
            id: id.into(),
            label: label.into(),
            kind: "move".into(),
            position: "top".into(),
            tag: tag.into(),
            lane: lane.into(),
        }
    }

    fn card(id: i64, tags: &[&str], archived: bool, values: &[(&str, &str)]) -> Task {
        Task {
            fields: Vec::new(),
            values: values
                .iter()
                .map(|(key, value)| (key.to_string(), value.to_string()))
                .collect::<HashMap<_, _>>(),
            id,
            title: format!("Card {id}"),
            notes: String::new(),
            lane: "Backlog".into(),
            tags: tags.iter().map(|tag| (*tag).into()).collect(),
            priority: "None".into(),
            module: String::new(),
            due: String::new(),
            archived,
            pinned: None,
            blocked_by: None,
        }
    }

    fn seed(db: &mut Connection, fields: Vec<CardField>, items: Vec<Task>) -> Result<()> {
        let mut workspace = store::read(db)?;
        let board = &mut workspace.projects[0];
        board.fields = fields;
        board.next = items.iter().map(|item| item.id).max().unwrap_or(0) + 1;
        board.items = items;
        assert_eq!(store::save(db, workspace)?, 204);
        Ok(())
    }

    #[test]
    fn due_moves_persist_once_and_catch_up_after_restart() -> Result<()> {
        let dir = tempdir()?;
        let path = dir.path().join("board.sqlite");
        let mut db = store::open(&path)?;
        let past = "2026-01-01T10:00:00Z";
        let future = "2026-01-01T10:05:00Z";
        seed(
            &mut db,
            vec![field("f-1", "Move", "", "Done")],
            vec![
                card(1, &["Task"], false, &[("f-1", past)]),
                card(2, &["Task"], false, &[("f-1", future)]),
                card(3, &["Task"], true, &[("f-1", past)]),
            ],
        )?;

        let outcome = run_once(&mut db, at("2026-01-01T10:02:00Z"))?;
        assert_eq!(outcome.consumed, 1);
        assert_eq!(outcome.moved, 1);
        assert_eq!(outcome.next, Some(at(future)));
        assert_eq!(outcome.revision, 2);

        let state = store::read(&db)?;
        let board = &state.projects[0];
        assert_eq!(board.items[0].lane, "Done");
        assert!(board.items[0].values.is_empty());
        assert_eq!(board.items[1].lane, "Backlog");
        assert_eq!(board.items[1].values["f-1"], future);
        assert_eq!(board.items[2].lane, "Backlog");
        assert_eq!(board.items[2].values["f-1"], past);
        let history = store::history(&db, "TASK", 1)?;
        assert!(!history.as_array().unwrap().is_empty());
        assert!(history.to_string().contains("lane"));

        let again = run_once(&mut db, at("2026-01-01T10:02:00Z"))?;
        assert_eq!(again.consumed, 0);
        assert_eq!(again.revision, 2);

        drop(db);
        let mut db = store::open(&path)?;
        let caught_up = run_once(&mut db, at("2026-01-01T10:06:00Z"))?;
        assert_eq!(caught_up.consumed, 1);
        assert_eq!(caught_up.moved, 1);
        assert_eq!(caught_up.next, None);
        assert_eq!(store::read(&db)?.projects[0].items[1].lane, "Done");
        Ok(())
    }

    #[test]
    fn skips_archived_unmatched_and_invalid_values_until_they_apply() -> Result<()> {
        let dir = tempdir()?;
        let path = dir.path().join("board.sqlite");
        let mut db = store::open(&path)?;
        let past = "2026-01-01T10:00:00Z";
        seed(
            &mut db,
            vec![
                field("f-1", "Bug move", "Bug", "Done"),
                field("f-2", "Move all", "", "In progress"),
            ],
            vec![
                card(1, &["Task"], false, &[("f-1", past), ("f-2", past)]),
                card(2, &["Bug"], false, &[("f-1", past)]),
                card(3, &["Bug"], true, &[("f-1", past)]),
            ],
        )?;

        let outcome = run_once(&mut db, at("2026-01-01T10:01:00Z"))?;
        assert_eq!(outcome.consumed, 2);
        assert_eq!(outcome.next, None);
        let state = store::read(&db)?;
        let board = &state.projects[0];
        assert_eq!(board.items[0].lane, "In progress");
        assert!(board.items[0].values.contains_key("f-1"));
        assert!(!board.items[0].values.contains_key("f-2"));
        assert_eq!(board.items[1].lane, "Done");
        assert_eq!(board.items[2].lane, "Backlog");
        assert_eq!(board.items[2].values["f-1"], past);

        let now = at("2026-01-01T10:01:00Z");
        let mut bad = board.clone();
        bad.items[0]
            .values
            .insert("f-1".into(), "not a time".into());
        assert!(!bad.valid());
        assert_eq!(apply_moves(&mut bad, now, 0).consumed, 0);

        let mut archived_board = board.clone();
        archived_board.archived = Some(true);
        assert_eq!(apply_moves(&mut archived_board, now, 0).consumed, 0);

        let mut state = state;
        state.projects[0].items[0].tags.push("Bug".into());
        assert_eq!(store::save(&mut db, state)?, 204);
        let outcome = run_once(&mut db, now)?;
        assert_eq!(outcome.consumed, 1);
        assert_eq!(outcome.moved, 1);
        let state = store::read(&db)?;
        assert_eq!(state.projects[0].items[0].lane, "Done");
        assert!(state.projects[0].items[0].values.is_empty());
        Ok(())
    }

    #[test]
    fn multiple_due_values_apply_in_chronological_order() -> Result<()> {
        let dir = tempdir()?;
        let path = dir.path().join("board.sqlite");
        let mut db = store::open(&path)?;
        let earlier = "2026-01-01T10:03:00Z";
        let later = "2026-01-01T10:05:00Z";
        let mut local = card(3, &["Task"], false, &[("f-3", earlier)]);
        local.fields = vec![field("f-3", "Local move", "", "In review")];
        seed(
            &mut db,
            vec![
                field("f-1", "To done", "", "Done"),
                field("f-2", "To progress", "", "In progress"),
            ],
            vec![
                card(1, &["Task"], false, &[("f-1", later), ("f-2", earlier)]),
                card(2, &["Task"], false, &[("f-1", earlier), ("f-2", later)]),
                local,
            ],
        )?;
        let outcome = run_once(&mut db, at("2026-01-01T10:06:00Z"))?;
        assert_eq!(outcome.consumed, 5);
        assert_eq!(outcome.moved, 5);
        assert_eq!(outcome.next, None);
        let state = store::read(&db)?;
        assert_eq!(state.projects[0].items[0].lane, "Done");
        assert_eq!(state.projects[0].items[1].lane, "In progress");
        assert_eq!(state.projects[0].items[2].lane, "In review");
        assert!(
            state.projects[0]
                .items
                .iter()
                .all(|item| item.values.is_empty())
        );
        Ok(())
    }

    #[test]
    fn revision_cache_skips_scans_and_wakes_at_deadline() -> Result<()> {
        let dir = tempdir()?;
        let path = dir.path().join("board.sqlite");
        let mut db = store::open(&path)?;
        let deadline = "2026-01-01T10:05:00Z";
        seed(
            &mut db,
            vec![field("f-1", "Move", "", "Done")],
            vec![card(1, &["Task"], false, &[("f-1", deadline)])],
        )?;
        let now = at("2026-01-01T10:00:00Z");
        let mut cache = Cache::default();
        assert_eq!(cache.wait(now), Duration::ZERO);

        let outcome = cache.refresh(&mut db, now)?;
        assert_eq!(outcome.consumed, 0);
        assert_eq!(cache.revision, Some(1));
        assert_eq!(cache.next, Some(at(deadline)));
        assert_eq!(cache.wait(now), POLL);
        let just_before = at(deadline) - chrono::Duration::milliseconds(200);
        assert_eq!(cache.wait(just_before), Duration::from_millis(200));

        let outcome = cache.refresh(&mut db, at(deadline))?;
        assert_eq!(outcome.consumed, 1);
        assert_eq!(outcome.moved, 1);
        assert_eq!(cache.revision, Some(2));
        assert_eq!(cache.next, None);
        assert_eq!(cache.wait(at(deadline)), POLL);
        Ok(())
    }

    #[test]
    fn retries_after_a_revision_conflict_without_losing_concurrent_edits() -> Result<()> {
        let dir = tempdir()?;
        let path = dir.path().join("board.sqlite");
        let mut db = store::open(&path)?;
        let now = at("2026-01-01T10:01:00Z");
        seed(
            &mut db,
            vec![field("f-1", "Move", "", "Done")],
            vec![card(
                1,
                &["Task"],
                false,
                &[("f-1", "2026-01-01T10:00:00Z")],
            )],
        )?;

        let mut conflict = true;
        let other_path = path.clone();
        let outcome = run_with(&mut db, now, |db, workspace| {
            if conflict {
                conflict = false;
                let mut other = store::open(&other_path)?;
                let mut state = store::read(&other)?;
                state.projects[0].name = "Concurrent edit".into();
                assert_eq!(store::save(&mut other, state)?, 204);
            }
            store::save(db, workspace)
        })?;

        assert_eq!(outcome.consumed, 1);
        assert_eq!(outcome.moved, 1);
        assert_eq!(outcome.revision, 3);
        let state = store::read(&db)?;
        assert_eq!(state.revision, 3);
        assert_eq!(state.projects[0].name, "Concurrent edit");
        assert_eq!(state.projects[0].items[0].lane, "Done");
        assert!(state.projects[0].items[0].values.is_empty());
        Ok(())
    }
}
