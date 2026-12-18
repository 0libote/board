# Board

A self-hosted, single-user project board inspired by [OpenBoard](https://github.com/igorsyrbu/openboard). This is an independent web implementation. It uses its own SQLite database and JSON format.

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

- Each installation has one board. Rename it in **Board settings** and use modules and labels to organise work.
- Drag cards between columns or open an item and change its status. Manual drag resets sorting. Add columns from the board menu and rename them from each column menu.
- Add modules and labels with the sidebar plus buttons. Open an item to edit, archive, restore or delete it.
- Reload to see changes made on another device. Older revisions are rejected on save. Copy any unsaved text before reloading. The workspace has a 5 MB JSON limit.

### Customising your board

Open **Board settings** from the sidebar or the board menu. Choose **Save changes** to apply your edits or **Cancel** to discard them.

- **General** sets the board name, singular and plural card names, starting column, priority and Markdown notes template. Try Everyday, Reading, Content or Hiring as a starting point. When cards already exist, review the destination for each occupied column, including archived cards. A layout changes the current board and retains existing card data.
- **Columns** controls names, colours, order and the columns used for progress tracking. Limits show a warning when the active count is over the limit. You can still move cards freely. Move all cards out before deleting a column.
- **Card fields** lets you hide built-in fields, change types and add text, number, date or checkbox fields. Select **On card** to show values on the board. Clear all values before removing a field or changing its type.
- **Appearance** previews themes, accent colours, icons and card styles.
- **My view** controls grouping, layout, completed-column visibility and card details for this browser. Other settings apply across devices.

### Finding and organising work

- **Overview** shows unfinished tasks and progress by column. This week runs through Sunday in your browser’s time zone. Board settings let you assign the completed and in-progress columns.
- Click **Modules** or **Labels** to manage names, colours and assignments. Removing a group clears its assignments while keeping the tasks.
- Open **Board settings** for a live appearance preview. Save to share the theme across devices. Board options control grouping, visible card fields and completed-column visibility. These display choices, filters and sorting are local to each browser.
- Click **Add card** in a column for quick entry, or use **+** for full details. Dragging between groups changes the corresponding property. A multi-label card appears once per label. Right-click a card for quick actions.
- Existing tasks autosave after a pause. **Done** saves pending edits and closes the panel. New tasks require **Create card**. Preview Markdown to tick checkboxes. Use **Blocked by** to link dependencies. Blocked is an indicator and does not prevent moving the task.
- History begins with changes made after this upgrade. Restoring a field records another change. Permanent deletion also removes history. The JSON export contains the current board only. A database backup includes history.

Press **Ctrl/⌘ K** or **/** for commands and board search, **N** to create an item, and **?** for shortcuts. With a card focused, use **F2** to rename, **Ctrl/⌘ [** or **Ctrl/⌘ ]** to move and **Ctrl/⌘ Enter** to complete.

## Data and upgrades

The first single-board startup combines older multi-project databases into the first active non-demo board. Other tasks receive new IDs, with dependencies and history remapped. Tasks from archived projects stay archived. An untouched Product Studio demo is skipped when another active board exists. SQLite retains the original workspace in the `before_single_board` table. Back up the database before upgrading.


The named volume `board-data` holds `/data/board.sqlite`. Run `docker compose up -d --build` after updating the source. Normal restarts and `docker compose down` retain data. **Adding `-v` to down deletes the volume.**

Use the board menu to download a JSON export. For a restorable backup, stop the service and copy the database.

```sh
docker compose stop board
docker compose cp board:/data/board.sqlite ./board-backup.sqlite
docker compose start board
```

To restore, back up the current database first, then run the following from the directory containing the saved file. This overwrites the current workspace.

```sh
docker compose stop board
docker compose run --rm -T --no-deps board sh -c 'cat > /data/board.sqlite' < board-backup.sqlite
docker compose start board
```

## Local development

Use Node.js 24 and npm. Run `npm ci`, `npm test`, `npm run build`, then `npm start`. Rebuild after client changes. The local server defaults to 127.0.0.1:8080 and stores data in `data/`. Compose reads `.env` automatically, npm start does not.

## Prebuilt image

Pushes to main test and publish a Linux amd64 image to GitHub Container Registry. Set `BOARD_IMAGE=ghcr.io/0libote/board:<full-commit-sha>` in the local environment file. Run `docker compose pull && docker compose up -d --no-build`. Use the previous commit tag to roll back the app, preserving the data volume.
