use super::*;
use crate::{
    model::{Task, TaskEdit},
    store,
};

fn catalog(p: &Permissions) -> Vec<Value> {
    let mut tools = vec![];
    let mut add = |name: &str,
                   description: &str,
                   properties: Value,
                   required: Vec<&str>,
                   read: bool,
                   destructive: bool| {
        tools.push(json!({"name":name,"description":description,
 "inputSchema":{"type":"object","properties":properties,"required":required,"additionalProperties":false},
 "annotations":{"readOnlyHint":read,"destructiveHint":destructive,"openWorldHint":false}}))
    };
    let id = json!({"type":"integer"});
    if p.read {
        add(
            "list_cards",
            "Get board columns, revision and up to 50 card summaries, including archived cards. Search titles, notes and tags with query.",
            json!({"offset":{"type":"integer","minimum":0},"query":{"type":"string"}}),
            vec![],
            true,
            false,
        );
        add(
            "get_card",
            "Read one card with notes and the current revision.",
            json!({"id":id}),
            vec!["id"],
            true,
            false,
        );
    }
    let mut fields = json!({
        "revision": id,
        "title": {"type":"string"},
        "notes": {"type":"string"},
        "lane": {"type":"string","description":"Exact column name"},
        "priority": {"type":"string","enum":["None","Low","Medium","High","Urgent"]},
        "due": {"type":"string","description":"YYYY-MM-DD or empty to clear"},
        "tags": {"type":"array","items":{"type":"string"},"description":"Exact tag names; empty array clears"}
    });
    if !p.read {
        if p.create {
            let properties = fields.as_object_mut().unwrap();
            properties.remove("revision");
            properties.remove("lane");
            add(
                "create_card",
                "Submit a new card to the default column.",
                fields,
                vec!["title"],
                false,
                false,
            );
        }
        return tools;
    }
    if p.create {
        add(
            "create_card",
            "Create a card using the revision from list_cards.",
            fields.clone(),
            vec!["title", "revision"],
            false,
            false,
        )
    }
    if p.edit {
        fields["id"] = id.clone();
        fields["archived"] = json!({"type":"boolean"});
        add(
            "edit_card",
            "Replace only supplied fields. Read the card first and pass its revision.",
            fields,
            vec!["id", "revision"],
            false,
            true,
        )
    }
    if p.delete {
        add(
            "delete_card",
            "Permanently delete a card and its history using the current revision.",
            json!({"id":id,"revision":id}),
            vec!["id", "revision"],
            false,
            true,
        )
    }
    tools
}
pub(super) fn dispatch(db: &mut Connection, p: Permissions, msg: Value) -> Result<Response> {
    let id = &msg["id"];
    let fail = |code: i32, message: &str| {
        Json(json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":message}}))
            .into_response()
    };
    if msg["jsonrpc"] != "2.0" || !msg["method"].is_string() {
        return Ok(fail(-32600, "Invalid request"));
    }
    if msg.get("id").is_none() {
        return Ok(StatusCode::ACCEPTED.into_response());
    }
    if !id.is_string() && !id.is_i64() {
        return Ok(fail(-32600, "Invalid id"));
    }
    let params = &msg["params"];
    let result = match msg["method"].as_str().unwrap() {
        "initialize" => {
            let version = params["protocolVersion"]
                .as_str()
                .filter(|v| matches!(*v, "2025-03-26" | "2025-06-18"))
                .unwrap_or("2025-11-25");
            json!({"protocolVersion":version,"capabilities":{"tools":{}},"serverInfo":{"name":"Board","version":env!("CARGO_PKG_VERSION")}})
        }
        "ping" => json!({}),
        "tools/list" => json!({"tools":catalog(&p)}),
        "tools/call" => {
            let Some(tool) = catalog(&p)
                .into_iter()
                .find(|t| t["name"] == params["name"])
            else {
                return Ok(fail(-32602, "Unknown or unavailable tool"));
            };
            let args = params.get("arguments").cloned().unwrap_or(json!({}));
            let schema = &tool["inputSchema"];
            if !args.is_object()
                || schema["required"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|key| args.get(key.as_str().unwrap()).is_none())
                || args.as_object().unwrap().iter().any(|(k, v)| {
                    match schema["properties"][k]["type"].as_str() {
                        Some("integer") => v.as_i64().is_none_or(|n| n < 0),
                        Some("string") => !v.is_string(),
                        Some("boolean") => !v.is_boolean(),
                        Some("array") => v
                            .as_array()
                            .is_none_or(|a| a.iter().any(|e| !e.is_string())),
                        _ => true,
                    }
                })
            {
                return Ok(fail(-32602, "Invalid tool arguments"));
            }
            let output = call(db, tool["name"].as_str().unwrap(), args)?;
            json!({"content":[{"type":"text","text":output.to_string()}],"isError":output.get("error").is_some()})
        }
        _ => return Ok(fail(-32601, "Method not found")),
    };
    Ok(Json(json!({"jsonrpc":"2.0","id":id,"result":result})).into_response())
}
fn call(db: &mut Connection, name: &str, mut args: Value) -> Result<Value> {
    let workspace = store::read(db)?;
    let board = &workspace.projects[0];
    let revision = workspace.revision;
    if name == "list_cards" {
        let q = args["query"].as_str().unwrap_or_default().to_lowercase();
        let offset = args["offset"].as_u64().unwrap_or_default() as usize;
        let mut matches = board
            .items
            .iter()
            .filter(|t| {
                q.is_empty()
                    || t.title.to_lowercase().contains(&q)
                    || t.notes.to_lowercase().contains(&q)
                    || t.tags.iter().any(|s| s.to_lowercase().contains(&q))
            })
            .skip(offset);
        let cards: Vec<_> = matches.by_ref().take(50).map(|t| json!({"id":t.id,"title":t.title,"lane":t.lane,"archived":t.archived,"priority":t.priority,"due":t.due,"tags":t.tags})).collect();
        return Ok(
            json!({"board":board.name,"columns":board.lanes,"tags":board.tags,"revision":revision,"cards":cards,"nextOffset":matches.next().map(|_|offset+50)}),
        );
    }
    let id = args["id"].as_i64().unwrap_or(board.next);
    let existing = board.items.iter().find(|t| t.id == id);
    if name != "create_card" && existing.is_none() {
        return Ok(json!({"error":"Card not found"}));
    }
    if name == "get_card" {
        return Ok(json!({"revision":revision,"card":existing}));
    }
    let submit_only = name == "create_card" && args.get("revision").is_none();
    if !submit_only && args["revision"] != revision {
        return Ok(json!({"error":"Board changed. Read again before retrying."}));
    }
    let status = if name == "delete_card" {
        store::delete(db, id, revision)?
    } else {
        let options = board.options.as_ref();
        let mut data = if let Some(item) = existing {
            serde_json::to_value(item)?
        } else {
            json!({
                "id":id, "notes":"", "module":"", "tags":[], "due":"", "archived":false,
                "lane":options.map_or(&board.lanes[0], |o| &o.start),
                "priority":options.map_or("None", |o| &o.priority)
            })
        };
        let fields = args.as_object_mut().unwrap();
        fields.remove("revision");
        data.as_object_mut().unwrap().append(fields);
        let item: Task = serde_json::from_value(data)?;
        store::write_task(
            db,
            existing.map(|t| t.id),
            TaskEdit { revision, item },
            None,
        )?
    };
    Ok(if status == 204 && submit_only {
        json!({"created":true})
    } else if status == 204 {
        json!({"id":id,"revision":revision+1})
    } else {
        json!({"error":"Card change rejected. Check column, tags, date, size and revision.","status":status})
    })
}

#[test]
fn submit_only_grants_cannot_read_existing_cards() -> Result<()> {
    let legacy: Permissions = serde_json::from_value(json!({"create":false}))?;
    assert!(legacy.read);
    let submit: Permissions = serde_json::from_value(json!({"read":false,"create":true}))?;
    let tools = catalog(&submit);
    assert_eq!(tools.len(), 1);
    assert_eq!(tools[0]["name"], "create_card");
    assert_eq!(tools[0]["inputSchema"]["required"], json!(["title"]));
    let dir = tempfile::tempdir()?;
    let mut db = store::open(&dir.path().join("test.sqlite"))?;
    assert_eq!(
        call(&mut db, "create_card", json!({"title":"Submission"}))?,
        json!({"created":true})
    );
    assert_eq!(store::read(&db)?.projects[0].items.len(), 1);
    Ok(())
}
