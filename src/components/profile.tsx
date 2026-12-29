"use client";

import { useState } from "react";
import { createInviteAction, unlinkLinkedinAction, updateProfileAction } from "@/app/actions";
import type { User } from "@/lib/users";
import { AvatarPicker } from "./avatar";
import { Modal } from "./modals";

export interface MeInfo {
  role: "owner" | "user";
  profile: User | null;
  linkedinEnabled: boolean;
}

export function ProfileModal(props: { me: MeInfo; onSaved: (u: User) => void; onFlash: (msg: string) => void; onClose: () => void }) {
  const u = props.me.profile as User;
  const [name, setName] = useState(u.name);
  const [avatar, setAvatar] = useState<string | null>(u.avatar);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setErr(null);
    const res = await updateProfileAction({ name, avatar });
    setBusy(false);
    if (!res.ok || !res.profile) return setErr(res.error ?? "Could not save");
    props.onSaved(res.profile);
    props.onFlash("Profile saved");
    props.onClose();
  };

  // Log ud på alle enheder (kun inviterede brugere): kræver et bekræftende klik nr. 2
  const [confirmAll, setConfirmAll] = useState(false);
  const logoutAll = async () => {
    if (!confirmAll) return setConfirmAll(true);
    setBusy(true);
    await fetch("/api/logout?all=1", { method: "POST" }).catch(() => {});
    // Fuld sideindlæsning: denne enheds session er slettet, de andre afvises ved næste kald
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/login");
  };

  const unlink = async () => {
    setBusy(true);
    const res = await unlinkLinkedinAction();
    setBusy(false);
    if (!res.ok || !res.profile) return setErr(res.error ?? "Could not remove LinkedIn");
    props.onSaved(res.profile);
    props.onFlash("LinkedIn is removed from the profile");
  };

  return (
    <Modal title="Profile" onClose={props.onClose}>
      <div className="form">
        <div className="field full">
          Profile picture
          <AvatarPicker name={name} value={avatar} onChange={setAvatar} />
        </div>
        <label className="full">
          Name
          <input id="profile-name" className="inp" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="field full">
          Username
          <span className="white">@{u.username}</span>
        </div>
        {props.me.linkedinEnabled && (
          <div className="field full">
            LinkedIn
            {u.linkedin ? (
              <div className="li-row">
                <span className="up">✓ Linked. You can log in with LinkedIn.</span>
                <button type="button" className="btn sm" disabled={busy} onClick={unlink}>
                  Remove
                </button>
              </div>
            ) : (
              <a className="btn li-btn" href="/api/linkedin/start?mode=link">
                <b>in</b> Link LinkedIn
              </a>
            )}
          </div>
        )}
        {props.me.role === "user" && (
          <div className="field full">
            Sessions
            <div className="li-row">
              <span className="dim">{confirmAll ? "You will be logged out here and on all other devices. Continue?" : "Lost a device? Log out everywhere at once."}</span>
              <button type="button" className="btn sm" disabled={busy} onClick={logoutAll}>
                {confirmAll ? "Yes, log out everywhere" : "Log out on all devices"}
              </button>
            </div>
          </div>
        )}
      </div>
      {err && <div className="err">{err}</div>}
      <div className="modal-f">
        <button className="btn" onClick={props.onClose}>
          Cancel
        </button>
        <button className="btn pri" disabled={busy || !name.trim()} onClick={save}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </Modal>
  );
}

export function InviteModal(props: { onFlash: (msg: string) => void; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [inv, setInv] = useState<{ code: string; link: string; expires: string } | null>(null);

  const create = async () => {
    setBusy(true);
    setErr(null);
    const res = await createInviteAction(note);
    setBusy(false);
    if (!res.ok || !res.code || !res.expires) return setErr(res.error ?? "Could not create the invitation");
    setInv({ code: res.code, link: `${window.location.origin}/register?invite=${res.code}`, expires: res.expires });
  };

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      props.onFlash(`${what} copied`);
    } catch {
      props.onFlash("Could not copy. Select the text and copy it yourself.");
    }
  };

  return (
    <Modal title="Invite a user" onClose={props.onClose}>
      {!inv ? (
        <>
          <p className="dim" style={{ marginTop: 0 }}>
            Create a personal link. Your friend creates their own profile with name, picture and their own FTMO account. They cannot see your accounts or trades.
          </p>
          <div className="form">
            <label className="full">
              For whom (optional, only for you)
              <input id="invite-note" className="inp" maxLength={40} placeholder="e.g. Anders" value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          </div>
          {err && <div className="err">{err}</div>}
          <div className="modal-f">
            <button className="btn" onClick={props.onClose}>
              Cancel
            </button>
            <button className="btn pri" disabled={busy} onClick={create}>
              {busy ? "Creating…" : "Create invitation"}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="form">
            <div className="field full">
              Link for your friend
              <div className="copy-row">
                <input id="invite-link" className="inp" readOnly value={inv.link} onFocus={(e) => e.target.select()} />
                <button className="btn pri" onClick={() => copy(inv.link, "Link")}>
                  Copy
                </button>
              </div>
            </div>
            <div className="field full">
              Code
              <div className="copy-row">
                <span className="invite-code">{inv.code}</span>
                <button className="btn sm" onClick={() => copy(inv.code, "Code")}>
                  Copy
                </button>
              </div>
            </div>
          </div>
          <p className="note">
            Can be used once and expires {new Date(inv.expires).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}. The code is only shown now, so copy it before you close.
          </p>
          <div className="modal-f">
            <button className="btn" onClick={props.onClose}>
              Close
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
