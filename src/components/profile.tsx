"use client";

import { useState } from "react";
import { createInviteAction, unlinkLinkedinAction, updateProfileAction } from "@/app/actions";
import type { User } from "@/lib/users";
import { Avatar, AvatarPicker } from "./avatar";
import { Modal } from "./modals";

export interface MeInfo {
  role: "owner" | "user";
  profile: User | null;
  linkedinEnabled: boolean;
}

/** Knap i toplinjen: hvem er logget ind. */
export function UserChip({ me, onClick }: { me: MeInfo; onClick: () => void }) {
  const name = me.profile?.name ?? "Ejer";
  return (
    <button className="user-chip" onClick={onClick} aria-label={me.profile ? "Åbn profil" : "Invitér en bruger"} title={me.profile ? "Profil" : "Invitér en bruger"}>
      <Avatar name={name} src={me.profile?.avatar ?? null} size={26} />
      <span>
        <span className="kpi-l">{me.role === "owner" ? "EJER" : "BRUGER"}</span>
        <span className="user-name">{name}</span>
      </span>
    </button>
  );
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
    if (!res.ok || !res.profile) return setErr(res.error ?? "Kunne ikke gemme");
    props.onSaved(res.profile);
    props.onFlash("Profil gemt");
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
    if (!res.ok || !res.profile) return setErr(res.error ?? "Kunne ikke fjerne LinkedIn");
    props.onSaved(res.profile);
    props.onFlash("LinkedIn er fjernet fra profilen");
  };

  return (
    <Modal title="PROFIL" onClose={props.onClose}>
      <div className="form">
        <div className="field full">
          PROFILBILLEDE
          <AvatarPicker name={name} value={avatar} onChange={setAvatar} />
        </div>
        <label className="full">
          NAVN
          <input id="profile-name" className="inp" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="field full">
          BRUGERNAVN
          <span className="white">@{u.username}</span>
        </div>
        {props.me.linkedinEnabled && (
          <div className="field full">
            LINKEDIN
            {u.linkedin ? (
              <div className="li-row">
                <span className="up">✓ Tilknyttet. Du kan logge ind med LinkedIn.</span>
                <button type="button" className="btn sm" disabled={busy} onClick={unlink}>
                  FJERN
                </button>
              </div>
            ) : (
              <a className="btn li-btn" href="/api/linkedin/start?mode=link">
                <b>in</b> TILKNYT LINKEDIN
              </a>
            )}
          </div>
        )}
        {props.me.role === "user" && (
          <div className="field full">
            SESSIONER
            <div className="li-row">
              <span className="dim">{confirmAll ? "Du logges ud her og på alle andre enheder. Fortsæt?" : "Mistet en enhed? Log ud overalt på én gang."}</span>
              <button type="button" className="btn sm" disabled={busy} onClick={logoutAll}>
                {confirmAll ? "JA, LOG UD OVERALT" : "LOG UD PÅ ALLE ENHEDER"}
              </button>
            </div>
          </div>
        )}
      </div>
      {err && <div className="err">{err}</div>}
      <div className="modal-f">
        <button className="btn" onClick={props.onClose}>
          ANNULLER
        </button>
        <button className="btn pri" disabled={busy || !name.trim()} onClick={save}>
          {busy ? "GEMMER…" : "GEM"}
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
    if (!res.ok || !res.code || !res.expires) return setErr(res.error ?? "Kunne ikke oprette invitation");
    setInv({ code: res.code, link: `${window.location.origin}/register?invite=${res.code}`, expires: res.expires });
  };

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      props.onFlash(`${what} kopieret`);
    } catch {
      props.onFlash("Kunne ikke kopiere. Markér teksten og kopiér selv.");
    }
  };

  return (
    <Modal title="INVITÉR EN BRUGER" onClose={props.onClose}>
      {!inv ? (
        <>
          <p className="dim" style={{ marginTop: 0 }}>
            Opret et personligt link. Din ven opretter sin egen profil med navn, billede og sin egen FTMO-konto. De kan ikke se dine konti eller handler.
          </p>
          <div className="form">
            <label className="full">
              TIL HVEM (valgfrit, kun til dig selv)
              <input id="invite-note" className="inp" maxLength={40} placeholder="fx Anders" value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          </div>
          {err && <div className="err">{err}</div>}
          <div className="modal-f">
            <button className="btn" onClick={props.onClose}>
              ANNULLER
            </button>
            <button className="btn pri" disabled={busy} onClick={create}>
              {busy ? "OPRETTER…" : "OPRET INVITATION"}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="form">
            <div className="field full">
              LINK TIL DIN VEN
              <div className="copy-row">
                <input id="invite-link" className="inp" readOnly value={inv.link} onFocus={(e) => e.target.select()} />
                <button className="btn pri" onClick={() => copy(inv.link, "Link")}>
                  KOPIÉR
                </button>
              </div>
            </div>
            <div className="field full">
              KODE
              <div className="copy-row">
                <span className="invite-code">{inv.code}</span>
                <button className="btn sm" onClick={() => copy(inv.code, "Kode")}>
                  KOPIÉR
                </button>
              </div>
            </div>
          </div>
          <p className="note">
            Kan bruges én gang og udløber {new Date(inv.expires).toLocaleDateString("da-DK", { day: "numeric", month: "long" })}. Koden vises kun nu, så kopiér den, før du lukker.
          </p>
          <div className="modal-f">
            <button className="btn" onClick={props.onClose}>
              LUK
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
