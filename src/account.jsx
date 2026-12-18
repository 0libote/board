import React, { useState } from "react";
import {
  Layers,
  ArrowRight,
  Eye,
  EyeOff,
  Check,
  SquareCheck,
  Diamond,
  Plus,
  Columns3,
  ChevronRight,
} from "lucide-react";
import "./account.css";

export async function post(action, data = {}) {
  return fetch("/api/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

function Password({ label, name, login }) {
  const [visible, toggle] = useState(false);
  return (
    <label>
      {label}
      <div className="secret">
        <input
          name={name}
          type={visible ? "text" : "password"}
          required
          minLength={name === "setupKey" ? 1 : 12}
          maxLength={name === "setupKey" ? 1024 : 256}
          autoComplete={
            login
              ? "current-password"
              : name === "setupKey"
                ? "off"
                : "new-password"
          }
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

function Preview() {
  return (
    <div className="welcome-art" aria-hidden="true">
      <div className="welcome-brand">
        <span className="logo">
          <Layers />
        </span>
        Board
      </div>
      <div className="samples">
        <div>
          <span>
            <Diamond /> PLAN-1
          </span>
          Sketch the idea<small>Design</small>
        </div>
        <div>
          <span>
            <SquareCheck /> PLAN-2
          </span>
          Build a prototype<small>In progress</small>
        </div>
        <div>
          <span>
            <Check /> PLAN-3
          </span>
          Share the first release<small>Done</small>
        </div>
      </div>
    </div>
  );
}

export function Account({ session, enter }) {
  const { setup, protectedSetup } = session;
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    if (!data.username.trim()) return setError("Enter a username.");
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
        return setError(
          setup
            ? "The current board password is incorrect."
            : "Incorrect username or password.",
        );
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
        <Preview />
        <section>
          <div className="welcome-brand">
            <span className="logo">
              <Layers />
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
                Projects keep related tasks together. Add a card for each task
                and move it across the board as you work.
              </p>
              <button className="start-choice" onClick={() => enter(true)}>
                <Plus />
                <span>
                  Create a project<small>Start with an empty board</small>
                </span>
                <ChevronRight />
              </button>
              <button className="start-choice" onClick={() => enter()}>
                <Columns3 />
                <span>
                  Explore the workspace
                  <small>Open the boards already here</small>
                </span>
                <ChevronRight />
              </button>
            </>
          ) : (
            <>
              <h1>{setup ? "Welcome to Board" : "Welcome back"}</h1>
              <p>
                {setup
                  ? "Create your account to manage this workspace from any device."
                  : "Sign in to continue to your workspace."}
              </p>
              <form onSubmit={submit}>
                {protectedSetup && (
                  <div>
                    <Password label="Current board password" name="setupKey" />
                    <small>
                      Use your existing installation password once to claim this
                      workspace.
                    </small>
                  </div>
                )}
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
                <div>
                  <Password
                    name="password"
                    label={setup ? "Choose a password" : "Password"}
                    login={!setup}
                  />
                  {setup && <small>Use at least 12 characters.</small>}
                </div>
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
