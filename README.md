# Board

A self-hosted, single-user project board inspired by [OpenBoard](https://github.com/igorsyrbu/openboard). This is an independent web implementation. The Rust executable serves the React UI and API and stores data in SQLite. It runs without a JavaScript runtime or a separate database service.

## Start with Docker Compose

From the repository root run

```sh
docker compose up -d --build
docker compose ps
```

Open [localhost:8080](http://localhost:8080) and choose your username and a password. Open your board and add your first task. Use **Sign out** in the sidebar on shared devices. Sessions expire after 30 days.

Compose binds to loopback by default. **Complete setup before exposing a fresh installation to other devices.** The first visitor can create the sole owner account.

### Upgrading from the browser password prompt

Keep the existing volume and complete registration before allowing other devices to connect. Choose a new username and password. Existing work is combined into one board. Once registered, only the owner can sign in. SQLite backups include the account and sessions, so keep them private.

### Access from another device

For a server with SSH access, run this on your laptop, replacing the SSH destination with your server.

```sh
ssh -N -L 8080:127.0.0.1:8080 user@your-server
```

Open the same localhost URL on the laptop while the tunnel runs. For a permanent URL on phones and computers, point your domain at the server and run an HTTPS reverse proxy on the host. For example, a Caddy site with a real domain and ports 80 and 443 available can use this configuration.

```caddyfile
board.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

Leave port 8080 private. The app itself serves plain HTTP. For a private VPN address you can set `BOARD_BIND` in `.env` to that interface's IP and recreate the container. All devices share one login and workspace.

## Using Board

- Each installation has one board. Rename it in **Board settings** and use modules and tags to organise work.
- Drag cards between columns or open an item and change its status. Manual drag resets sorting. Add columns from the board menu and rename them from each column menu.
- Add modules and tags with the sidebar plus buttons. Open an item to edit, archive, restore or delete it.
- Visible boards receive revision updates over WebSocket and catch up when reopened or reconnected. Reverse proxies must forward WebSocket upgrades at `/api/workspace/live`, preserve the Host header and set X-Forwarded-Proto for HTTPS. Updates pause during saves, unsaved edits, card creation and settings changes. Older revisions are rejected on save. Copy any unsaved text before reloading. The workspace has a 5 MB JSON limit.

### Connect an assistant with MCP

Open **Board settings → MCP** and copy the server URL. The default is read-only, including notes and archived cards. For a submission inbox, clear **Read all cards** and check **Create cards**. This allows creating cards in the default column without seeing the board. Editing and deleting require read access. You can independently allow creating cards, editing and archiving them, and permanently deleting them with their history. Choose **Revoke** to disconnect a client immediately. To change permissions, revoke and reconnect.

**API key** — Choose the public or local URL. Set `BOARD_LAN_URL` to the trusted LAN origin to offer it even when opening settings remotely. Name the client, choose permissions and select **Create API key**. Copy the key before leaving the tab. Choose Streamable HTTP in your client, paste the server URL and set the header below. Use HTTPS for remote connections. Keys work until revoked and only authenticate requests to `/mcp`.

```http
Authorization: Bearer <your-key>
```

**ChatGPT OAuth** — Complete owner setup first. Put Board behind a public HTTPS reverse proxy as described above. Set `BOARD_PUBLIC_URL=https://board.example.com` in Compose’s `.env` file, using your own origin without a path. Run `docker compose up -d --build`. For a standalone server, set the same environment variable and restart Board.

If using Cloudflare Tunnel, set `BOARD_CLOUDFLARED_IP` only to the trusted tunnel peer address seen by Board. Board then uses CF-Connecting-IP from that peer to limit login attempts per visitor. Interactive proxy login pages on discovery, registration, token exchange or MCP endpoints prevent ChatGPT from connecting.

Add the copied URL (for example, `https://board.example.com/mcp`) in ChatGPT’s MCP app setup. Choose OAuth and leave client credentials blank for automatic registration. Sign in to Board, review the permissions and choose **Allow access**. OAuth accepts ChatGPT callbacks only. Access tokens last one hour and the connection expires after 30 days without a refresh.

Try asking the assistant to list unfinished cards. Read access exposes `list_cards` and `get_card` plus the permitted subset of `create_card`, `edit_card` and `delete_card`. Reload Board to see changes. Database backups include grants, so restoring an older backup can restore access revoked since that backup.

### Customising your board

Open **Board settings** from the sidebar or the board menu. Choose **Save changes** to apply your edits or **Cancel** to discard them.

- **General** sets the board name, singular and plural card names, starting column, priority and Markdown notes template. Try Everyday, Reading, Content or Hiring as a starting point. When cards already exist, review the destination for each occupied column, including archived cards. A layout changes the current board and retains existing card data.
- **Columns** controls names, colours, order and the columns used for progress tracking. Limits show a warning when the active count is over the limit. You can still move cards freely. Move all cards out before deleting a column.
- **Tags** are optional. Find or create them in the card editor. New cards inherit an active tag filter. Open **Tags** to create a tag or click a tag to edit it. Under **Quick tags**, click the name to edit or the filter icon to see matching cards.
- **Card layout** lets you drag a field type onto a tag’s card preview. Drag an existing field to move it or reorder it. You can also click a field type, then use Placement and the arrow buttons. Select a scheduled move to choose its destination. Save once to update all matching cards, including archived ones.
- **Board settings → Manage tags** lets you rename, recolor or remove tags across the board.
- **Board settings → Card fields → Add field** adds a labeled input to all cards or cards with one tag. Choose short text, long text, a checkbox, a date or a scheduled move. Place fields under the title, above or below notes, with properties or below tags. Arrows set their order within each position. Save changes to apply the layout.
- **Fields for this card only** adds inputs to a single open card. Shared fields appear first. Every card stores its own answers. Removing a tag from a card hides the fields and keeps the answers. Deleting a field or deleting its tag from the board removes its saved values and pending moves.
- **Scheduled move** sends a card to the chosen column once. Enter the time in your device’s time zone. Clear the date and time to cancel. The server runs moves while the browser is closed and catches up after a restart. Archiving a card or removing its matching tag pauses the move. Restoring the card or tag resumes it, including overdue moves.
- **Appearance** defaults to Mono, which keeps colour for tags and status. Six colour palettes are also available in light or dark mode. Pick a starting palette, then choose **Custom** to edit the gradient, sidebar and accent with the colour picker or six-digit hex codes. **Save changes** stores one custom palette per board. Switching to a preset or resetting appearance keeps your custom colours available.
- **My view** controls grouping, layout, completed-column visibility and card details for this browser. Other settings apply across devices.

### Finding and organising work

- **Overview** shows unfinished tasks and progress by column. This week runs through Sunday in your browser’s time zone. Board settings let you assign the completed and in-progress columns.
- Click **Modules** or **Tags** to manage names, colours and assignments. Removing a group clears its assignments while keeping the tasks.
- Open **Board settings** for a live appearance preview. Save to share the theme across devices. Board options control grouping, visible card fields and completed-column visibility. These display choices, filters and sorting are local to each browser.
- Click **Add card** in a column for quick entry, or use **+** for full details. Enable **Open editor after quick add** in **Board settings → My view** to edit details as soon as a quick entry saves. Dragging between groups changes the corresponding property. A multi-tag card appears once per tag. Right-click a card for quick actions.
- Existing tasks autosave after a pause. **Done** saves pending edits and closes the panel. New tasks require **Create card**. Existing cards open in **View** so you can tick checkboxes. Choose **Edit** to change the Markdown. Use **Blocked by** to link dependencies. Blocked is an indicator and does not prevent moving the task.
- In **History**, filter by field or switch between newest and oldest first. Expand **Notes** to compare versions. History begins with changes made after this upgrade. Restoring a field records another change. Permanent deletion also removes history. The JSON export contains the current board only. A database backup includes history.

Press **Ctrl/⌘ K** or **/** for commands and board search, **N** to create an item, and **?** for shortcuts. With a card focused, use **F2** to rename, **Ctrl/⌘ [** or **Ctrl/⌘ ]** to move and **Ctrl/⌘ Enter** to complete.

## Data and upgrades

The Compose volume `board-data` holds `/data/board.sqlite` and `/data/backups/`. Rebuild with `docker compose up -d --build`. Normal restarts and `docker compose down` preserve the volume. **Adding `-v` to down deletes the volume.** Use local storage that supports SQLite write-ahead logging (WAL).

### Moving from Node to Rust

Stop the old service and save an independent copy before upgrading. For the old Node image, run these commands from the existing Compose project.

```sh
umask 077
docker compose stop board
docker compose cp board:/data/board.sqlite ./board-node.sqlite
docker compose up -d --build
```

The first Rust startup saves `backups/pre-rust.sqlite` before migrating the old workspace in a transaction. The new schema stores board settings separately from ordered task rows. History, existing sessions and the owner account carry over. A successful password login upgrades the old scrypt hash to Argon2id.

Older multi-project installations merge into the first active non-demo board. The migration remaps task IDs, dependencies and history, preserves archived work and skips an untouched Product Studio demo when another active board exists.

**Rolling back to Node requires the original database.** Stop the Rust service, use the Rust restore command below with `board-node.sqlite`, then switch to the previous image before starting Board. Edits made after that snapshot will be absent from the old board.

Board merges card types and labels into tags on upgrade. Exact names merge once, with custom tag colors taking precedence over label colors. A copy of the original database is saved in `backups/pre-tags.sqlite` for version 1 or `backups/pre-merged-tags.sqlite` for version 2. For versions 3 and 4, Board saves the original database in `backups/pre-field-removal.sqlite` before removing custom fields, their values and their history. Existing tags remain ordinary tags. Older versions cannot open the upgraded database.

### Backups and restore

Board takes an online SQLite snapshot at startup on configured installations and every 24 hours afterward. A fresh installation waits one hour before its first snapshot. It keeps the seven latest dated snapshots under `backups/` with at most one per UTC date. Migration and pre-restore copies are separate. Keep a private off-host copy as well. The files include password hashes and session records.

To export a consistent snapshot while Board is running, use a new file name each time. Copying just the live SQLite file can miss committed WAL data.

```sh
umask 077
docker compose exec -T board /board --backup > board-backup.sqlite
```

To replace the current database, stop the server first. The restore command checks SQLite integrity and the schema version, then saves a copy of the existing database before writing. Restore only trusted backups.

```sh
docker compose stop board
docker compose run --rm -T --no-deps board --restore < board-backup.sqlite
docker compose start board
```

The standalone binary supports the same `--backup` and `--restore` streams. Use the same `DATA_DIR` as the running service. The JSON download in Board contains current board content only.

## Local development

Use Bun 1.4.5, stable Rust with Cargo and a C compiler for bundled SQLite. The web build must precede Cargo because the executable embeds the contents of `dist/` and precompresses text assets with Brotli.

```sh
bun install --frozen-lockfile
bun run build
cargo build --locked --release
./target/release/board
```

The defaults are `HOST=127.0.0.1`, `PORT=8080` and `DATA_DIR=data`. Rebuild the web app and binary after frontend changes. Run `bun run bindings` after editing Rust API models to regenerate `src/generated.ts`. CI checks for drift.

### Checks

```sh
bun run format:check
bun run test
bun run build
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo build --locked
bunx playwright install chromium
bun run e2e
```

Playwright uses an isolated temporary database. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to select a local Chromium executable.

### Performance

On Linux, build the release binary and run `bun scripts/benchmark.ts`. For a matched comparison, supply the old checkout's server path with its dependencies installed and set `NODE` to the Node 24 binary.

```sh
NODE=/path/to/node bun scripts/benchmark.ts /path/to/old/server.js
```

The benchmark rotates fresh processes across three trials for each workload. It measures startup, a one-second idle sample and 30 paced read/edit pairs at ten pairs per second, using 100 and 1,000 tasks. It reports per-trial results and medians and ranges in JSON Lines. The full-board runs use GET and PUT. The single-task runs use GET and PATCH. Browser rendering, password hashing peaks and external network latency are outside the active workload.

## Prebuilt image

Pushes to main test and publish a Linux amd64 image to GitHub Container Registry. Set `BOARD_IMAGE=ghcr.io/0libote/board:<full-commit-sha>` in the local environment file. Run `docker compose pull && docker compose up -d --no-build`. Check database compatibility before changing image versions.
