import React, { useState } from "react";
import { ArrowRight, Eye, EyeOff, Columns3 } from "lucide-react";
import "./account.css";

export async function post(action: string, data = {}) {
  return fetch("/api/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

function Password({
  label,
  name,
  login,
}: {
  name: string;
  login?: boolean;
  label: string;
}) {
  const [visible, toggle] = useState(false);
  return (
    <label>
      {label}
      <div className="secret">
        <input
          name={name}
          type={visible ? "text" : "password"}
          required
          maxLength={256}
          autoComplete={login ? "current-password" : "new-password"}
        />
        <button
          type="button"
          aria-label={(visible ? "Hide " : "Show ") + label.toLowerCase()}
          onClick={() => toggle(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </label>
  );
}

export function Account({
  session,
  enter,
}: {
  session: { setup: boolean };
  enter: () => Promise<void>;
}) {
  const { setup } = session;
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    if (!String(data.username).trim()) return setError("Enter a username.");
    if (setup && data.password !== data.confirm)
      return setError("The passwords don’t match. Try again.");
    delete data.confirm;
    setBusy(true);
    setError("");
    try {
      const response = await post(setup ? "setup" : "login", data);
      if (response.status === 409) return location.reload();
      if (response.status === 429)
        return setError("Please wait a minute before trying again.");
      if (response.status === 401)
        return setError("Incorrect username or password.");
      if (!response.ok) throw Error();
      if (setup) setReady(true);
      else await enter();
    } catch {
      setError("Couldn’t connect to Board. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="shell welcome">
      <div className="account">
        <section>
          <div className="welcome-brand">
            <span className="logo">
              <Columns3 />
            </span>
            Board
          </div>
          {setup && (
            <div className="steps">
              <span />
              <span className={ready ? "filled" : ""} />
              Step {ready ? 2 : 1} of 2
            </div>
          )}
          {ready ? (
            <>
              <h1>You're all set</h1>
              <p>
                Start with a card or choose a layout in Board settings. You can
                rename columns and add your own fields at any time.
              </p>
              <button className="primary" onClick={() => enter()}>
                <Columns3 />
                Open my board
                <ArrowRight />
              </button>
            </>
          ) : (
            <>
              <h1>{setup ? "Create your account" : "Sign in"}</h1>
              <p>
                {setup
                  ? "Choose a username and password for your board."
                  : "Use your account to open your board."}
              </p>
              <form onSubmit={submit}>
                <label>
                  Username
                  <input
                    autoComplete="username"
                    name="username"
                    required
                    maxLength={48}
                    autoCapitalize="none"
                    spellCheck="false"
                  />
                </label>
                <Password
                  name="password"
                  label={setup ? "Choose a password" : "Password"}
                  login={!setup}
                />
                {setup && <Password name="confirm" label="Confirm password" />}
                {error && <div role="alert">{error}</div>}
                <button className="primary" disabled={busy}>
                  {busy ? "Please wait…" : setup ? "Create account" : "Sign in"}
                  <ArrowRight />
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
