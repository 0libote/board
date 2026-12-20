import React, { useEffect, useState } from "react";
import { post } from "./account";
import { Copy } from "lucide-react";

const actions = ["create", "edit", "delete"] as const;
type Permissions = Partial<Record<(typeof actions)[number], boolean>>;
type Grant = {
  id: number;
  name: string;
  oauth: boolean;
  permissions: Permissions;
};
type Connections = { origin: string; grants: Grant[] };

function Access({
  permissions,
  change,
}: {
  permissions: Permissions;
  change: (p: Permissions) => void;
}) {
  return (
    <div className="mcp-access">
      <small>
        Includes read access to all cards, notes and archived cards.
      </small>
      <div className="choices">
        {actions.map((action) => (
          <label className="tick" key={action}>
            <input
              type="checkbox"
              checked={!!permissions[action]}
              onChange={(e) =>
                change({ ...permissions, [action]: e.target.checked })
              }
            />
            {action === "delete"
              ? "Delete permanently"
              : action === "create"
                ? "Create cards"
                : "Edit and archive"}
          </label>
        ))}
      </div>
    </div>
  );
}

function CopyValue({ label, value }: { label: string; value: string }) {
  const [message, set] = useState("");
  return (
    <div className="mcp-row">
      <label>
        {label}
        <input readOnly value={value} onFocus={(e) => e.target.select()} />
      </label>
      <button
        type="button"
        aria-label={label === "Server URL" ? "Copy server URL" : "Copy API key"}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            set("Copied");
          } catch {
            set("Select and copy manually");
          }
        }}
      >
        <Copy />
        {message}
      </button>
    </div>
  );
}

async function connections(signal?: AbortSignal): Promise<Connections> {
  const res = await fetch("/api/mcp", { signal });
  if (!res.ok) throw Error();
  return res.json();
}

export function Integrations() {
  const [data, set] = useState<Connections>();
  const [permissions, change] = useState<Permissions>({});
  const [name, rename] = useState("");
  const [key, reveal] = useState("");
  const [busy, working] = useState(false);
  const [error, warn] = useState("");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Load current grants when the settings tab opens.
  useEffect(() => {
    const controller = new AbortController();
    connections(controller.signal)
      .then(set)
      .catch(() => {
        if (!controller.signal.aborted)
          warn("Couldn’t load connections. Reopen this tab to retry.");
      });
    return () => controller.abort();
  }, []);
  async function update(grant?: Grant) {
    if (grant && !window.confirm("Revoke access for " + grant.name + "?"))
      return;
    working(true);
    warn("");
    try {
      const res = grant
        ? await fetch("/api/mcp/" + grant.id, { method: "DELETE" })
        : await post("mcp", { name, permissions });
      if (!res.ok) throw Error();
      if (!grant) {
        reveal((await res.json()).key);
        rename("");
        change({});
      } else reveal("");
      set(await connections());
    } catch {
      warn(
        "Couldn’t confirm the change. Reopen this tab to check connections.",
      );
    } finally {
      working(false);
    }
  }
  return (
    <>
      {error && <span role="alert">{error}</span>}
      {data && (
        <>
          <h3>Connect an MCP client</h3>
          <CopyValue
            label="Server URL"
            value={(data.origin || location.origin) + "/mcp"}
          />
          <small>
            {data.origin
              ? "In ChatGPT, add this URL as an MCP app, choose OAuth and approve permissions in Board."
              : "For ChatGPT OAuth, set BOARD_PUBLIC_URL to your public HTTPS address and restart Board."}
          </small>
          <h3>API key</h3>
          <small>
            For other clients, use Streamable HTTP with an Authorization header
            containing Bearer followed by a space and the key. Changes here take
            effect immediately.
          </small>
          {key ? (
            <>
              <CopyValue
                key={key}
                label="Copy your key now. It won’t be shown again."
                value={key}
              />
              <button type="button" onClick={() => reveal("")}>
                Hide key
              </button>
            </>
          ) : (
            <>
              <label>
                Connection name
                <input
                  placeholder="My assistant"
                  maxLength={64}
                  value={name}
                  onChange={(e) => rename(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.preventDefault();
                  }}
                />
              </label>
              <Access permissions={permissions} change={change} />
              <div>
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !name.trim()}
                  onClick={() => update()}
                >
                  Create API key
                </button>
              </div>
            </>
          )}
          <h3>Connections</h3>
          {!data.grants.length && <small>No connections yet.</small>}
          {data.grants.map((g) => (
            <div className="mcp-row" key={g.id}>
              <div>
                <strong>{g.name}</strong>
                <br />
                <small>
                  {g.oauth ? "OAuth" : "API key"} · Read
                  {actions
                    .filter((a) => g.permissions[a])
                    .map((a) => " · " + a)}
                </small>
              </div>
              <button type="button" disabled={busy} onClick={() => update(g)}>
                Revoke
              </button>
            </div>
          ))}
        </>
      )}
    </>
  );
}

export function Consent({ username }: { username: string }) {
  const [permissions, change] = useState<Permissions>({});
  const [busy, set] = useState(false);
  const [error, warn] = useState(false);
  async function decide(allow: boolean) {
    set(true);
    try {
      const res = await post("mcp/approve" + location.search, {
        allow,
        permissions,
      });
      if (!res.ok) throw Error();
      location.replace((await res.json()).redirect);
    } catch {
      warn(true);
      set(false);
    }
  }
  return (
    <div className="shell welcome">
      <div className="account">
        <h1>Connect Board to ChatGPT?</h1>
        <p>
          Signed in as {username}. Only approve if you started this connection
          in ChatGPT.
        </p>
        <Access permissions={permissions} change={change} />
        <p>Revoke access anytime in Board settings under MCP.</p>
        {error && (
          <p role="alert">
            Invalid or expired request. Restart the connection from ChatGPT.
          </p>
        )}
        <div className="choices">
          <button disabled={busy} onClick={() => decide(false)}>
            Deny
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() => decide(true)}
          >
            Allow access
          </button>
        </div>
      </div>
    </div>
  );
}
