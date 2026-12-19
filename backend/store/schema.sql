CREATE TABLE IF NOT EXISTS owner (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    username TEXT NOT NULL,
    salt TEXT NOT NULL,
    password_hash BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    hash BLOB PRIMARY KEY,
    expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS history (
    project TEXT,
    item INTEGER,
    revision INTEGER,
    at TEXT,
    changes TEXT,
    PRIMARY KEY(project, item, revision)
);

CREATE TABLE board (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    revision INTEGER NOT NULL,
    metadata TEXT NOT NULL,
    bytes INTEGER NOT NULL
);
CREATE TABLE tasks (
    id INTEGER PRIMARY KEY,
    position INTEGER NOT NULL,
    data TEXT NOT NULL
);
CREATE INDEX tasks_order ON tasks(position);
