import React, { useEffect, useState } from "react";
import { post } from "./account";
import { Columns3, Copy, Eye, SquarePlus, Pencil, Trash2 } from "lucide-react";

const actions = ["read", "create", "edit", "delete"] as const;
const labels = {
  read: "Read all cards",
  create: "Create cards",
  edit: "Edit and archive",
  delete: "Delete permanently",
};
const details = {
  read: [Eye, "Includes notes and archived cards."],
  create: [SquarePlus, "Add new cards to your board."],
  edit: [Pencil, "Change card details, move or archive cards."],
  delete: [Trash2, "Remove cards and their history. This can’t be undone."],
} as const;
const defaults = { read: true };
type Permissions = Partial<Record<(typeof actions)[number], boolean>>;
type Grant = {
  id: number;
  name: string;
  oauth: boolean;
  permissions: Permissions;
};
type Connections = { origin: string; lan: string; grants: Grant[] };

function Access({
  detailed = false,
  permissions,
  change,
}: {
  detailed?: boolean;
  permissions: Permissions;
  change: (p: Permissions) => void;
}) {
  return (
    <div className="mcp-access" role="group" aria-label="Permissions">
      <strong>Permissions</strong>
      <div className={detailed ? "consent-list" : "choices"}>
        {actions.map((action) => {
          const [Icon, description] = details[action];
          return (
            <label
              className={detailed ? "consent-option" : "tick"}
              key={action}
            >
              {detailed && (
                <>
                  <Icon aria-hidden="true" />
                  <span>
                    {labels[action]}
                    <small id={"detail-" + action}>{description}</small>
                  </span>
                </>
              )}
              <input
                type="checkbox"
                aria-label={labels[action]}
                aria-describedby={detailed ? "detail-" + action : undefined}
                checked={!!permissions[action]}
                disabled={
                  !permissions.read &&
                  (action === "edit" || action === "delete")
                }
                onChange={(e) =>
                  change(
                    action === "read" && !e.target.checked
                      ? { read: false, create: permissions.create }
                      : { ...permissions, [action]: e.target.checked },
                  )
                }
              />
              {!detailed && labels[action]}
            </label>
          );
        })}
      </div>
      {(!detailed || !permissions.read) && (
        <small>
          {permissions.read
            ? "Includes notes and archived cards."
            : permissions.create
              ? "This client can submit cards without seeing your board."
              : "Choose Read or Create. Editing and deleting require read access."}
        </small>
      )}
    </div>
  );
}

function CopyValue({ label, value }: { label: string; value: string }) {
  const [message, set] = useState("");
  return (
    <div className="mcp-row mcp-copy">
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
  const [permissions, change] = useState<Permissions>(defaults);
  const [name, rename] = useState("My assistant");
  const [oauth, chooseOAuth] = useState(false);
  const [local, chooseLocal] = useState(false);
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
        rename("My assistant");
        change(defaults);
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
          <div className="choices" aria-label="Connection method" role="group">
            <button
              type="button"
              className={!oauth ? "active" : ""}
              aria-pressed={!oauth}
              onClick={() => chooseOAuth(false)}
            >
              API key
            </button>
            <button
              type="button"
              className={oauth ? "active" : ""}
              aria-pressed={oauth}
              onClick={() => chooseOAuth(true)}
            >
              ChatGPT (OAuth)
            </button>
          </div>
          {oauth ? (
            data.origin ? (
              <>
                <CopyValue
                  key="oauth"
                  label="Server URL"
                  value={data.origin + "/mcp"}
                />
                <small>
                  In ChatGPT, add an MCP app with this URL. Choose OAuth, leave
                  client credentials blank and sign in to Board to choose
                  permissions.
                </small>
              </>
            ) : (
              <small>
                Set BOARD_PUBLIC_URL to your public HTTPS address and restart
                Board to enable OAuth.
              </small>
            )
          ) : (
            <>
              {data.origin && (data.lan || location.origin) !== data.origin && (
                <label>
                  Network
                  <select
                    value={local ? "lan" : "public"}
                    onChange={(e) => chooseLocal(e.target.value === "lan")}
                  >
                    <option value="public">Public HTTPS</option>
                    <option value="lan">Local network</option>
                  </select>
                </label>
              )}
              <CopyValue
                key={String(local)}
                label="Server URL"
                value={
                  ((local ? data.lan : data.origin) || location.origin) + "/mcp"
                }
              />
              <small>
                Use Streamable HTTP with{" "}
                <code>Authorization: Bearer &lt;key&gt;</code>.
                {local ? " Use HTTP only on a trusted network." : ""}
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
                      placeholder="Enter a connection name"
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
                      disabled={
                        busy ||
                        !name.trim() ||
                        (!permissions.read && !permissions.create)
                      }
                      onClick={() => update()}
                    >
                      Create API key
                    </button>
                  </div>
                </>
              )}
            </>
          )}
          <h3>Connections</h3>
          <small>Keys and revocations take effect immediately.</small>
          {!data.grants.length && <small>No connections yet.</small>}
          {data.grants.map((g) => (
            <div className="mcp-row" key={g.id}>
              <div>
                <strong>{g.name}</strong>
                <br />
                <small>
                  {g.oauth ? "OAuth" : "API key"}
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
  const [permissions, change] = useState<Permissions>(defaults);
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
      <div role="main" className="account consent">
        <div className="welcome-brand">
          <span className="logo">
            <Columns3 aria-hidden="true" />
          </span>
          Board
          <span className="consent-user">
            Signed in as <strong>{username}</strong>
          </span>
        </div>
        <h1>Connect Board to ChatGPT?</h1>
        <p>Only approve if you started this connection in ChatGPT.</p>
        <Access detailed permissions={permissions} change={change} />
        <p>
          Revoke access anytime in <strong>Board settings → MCP</strong>.
        </p>
        {error && (
          <p role="alert">
            Invalid or expired request. Restart the connection from ChatGPT.
          </p>
        )}
        <div className="consent-actions">
          <button disabled={busy} onClick={() => decide(false)}>
            Deny
          </button>
          <button
            className="primary"
            disabled={busy || (!permissions.read && !permissions.create)}
            onClick={() => decide(true)}
          >
            Allow access
          </button>
        </div>
      </div>
    </div>
  );
}
