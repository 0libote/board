# Board

A self-hosted, single-user project board inspired by [OpenBoard](https://github.com/igorsyrbu/openboard). This is an independent web implementation. It uses its own SQLite database and JSON format.

## Start with Docker Compose

From the repository root run

```sh
docker compose up -d --build
docker compose ps
```

Open [localhost:8080](http://localhost:8080) and choose your username and a password of at least 12 characters. Then create your first project or explore the example board. Use **Sign out** in the sidebar on shared devices. Sessions expire after 30 days.

Compose binds to loopback by default. **Complete setup before exposing a fresh installation to other devices.** The first visitor can create the sole owner account. To restrict setup when deploying remotely, set `BOARD_PASSWORD` to a random setup key in the environment file before starting the container.

### Upgrading from the browser password prompt

Keep your existing volume and `BOARD_PASSWORD` when upgrading. Enter that password once in **Current board password** and choose your own credentials. All existing projects stay in place. Once registered, only the new login works. The setup key cannot reset the account. SQLite backups include the account and sessions, so keep them private.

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

- Start with the sample Product Studio board or open the project dropdown and choose **New project**. You can delete the sample in its project settings once you have another project.
- Drag cards between columns or open an item and change its status. Manual drag resets sorting. Add columns from the board menu and rename them from each column menu.
- Add modules and labels with the sidebar plus buttons. Search and filters apply to the current project. Open an item to edit, archive, restore or delete it.
- Reload to see changes made on another device. Older revisions are rejected on save. Copy any unsaved text before reloading. The workspace has a 5 MB JSON limit.

## Data and upgrades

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

Use Node.js 24 and npm. Run `npm ci`, `npm test`, `npm run build`, then `npm start`. Rebuild after client changes. The local server defaults to 127.0.0.1:8080 and stores data in `data/`. Set `BOARD_PASSWORD` in the shell to require a setup key. Compose reads `.env` automatically, npm start does not.

## Prebuilt image

Pushes to main test and publish a Linux amd64 image to GitHub Container Registry. Set `BOARD_IMAGE=ghcr.io/0libote/board:<full-commit-sha>` in the local environment file. Run `docker compose pull && docker compose up -d --no-build`. Use the previous commit tag to roll back the app, preserving the data volume.
