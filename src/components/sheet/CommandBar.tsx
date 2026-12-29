"use client";

// Kommandolinjen langs bunden. Svar, besked og fejl skrives i den samme linje. Forslagene åbner opad (nedad på telefonen).
import type { ReactNode, RefObject } from "react";
import type { Suggestion } from "@/lib/functions";
import { cls } from "@/lib/format";
import { CommandLine } from "../CommandLine";
import type { Msg } from "./types";

export function CommandBar({ inputRef, run, accepts, suggest, placeholder = "pair, number, account, sheet or function", msg, hints, onHelp }: { inputRef: RefObject<HTMLInputElement | null>; run: (raw: string) => void; accepts: (raw: string) => boolean; suggest: (raw: string) => Suggestion[]; placeholder?: string; msg?: Msg | null; hints?: ReactNode; onHelp: () => void }) {
  return (
    <div className="cb">
      <CommandLine onRun={run} inputRef={inputRef} suggestFn={suggest} accepts={accepts} placeholder={placeholder} />
      <p className={cls("cb-msg", msg?.warn && "is-warn")} role={msg?.warn ? "alert" : "status"} title={msg?.text}>
        {msg && <span>{msg.text}</span>}
      </p>
      {!msg && (
        <span className="cb-keys">
          {hints}
          <span>
            <kbd>1</kbd>–<kbd>6</kbd> sheet
          </span>
          <span>
            <kbd>⌘K</kbd> search
          </span>
          <button type="button" onClick={onHelp}>
            <kbd>?</kbd> help
          </button>
        </span>
      )}
    </div>
  );
}
