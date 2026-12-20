import Link from "next/link";
import { cls } from "@/lib/format";

const TABS = [
  ["fx", "/", "FX-TERMINAL"],
  ["aktier", "/aktier", "AKTIER"],
  ["crypto", "/crypto", "CRYPTO"],
  ["kant", "/kant", "MIN KANT"],
  ["lab", "/lab", "LAB"],
  ["cockpit", "/lab-ui", "COCKPIT"],
  ["blind", "/blind", "BLIND"],
  ["tid", "/tid", "TID"],
  ["held", "/held", "HELD"],
  ["lot", "/beregner", "LOT"],
  ["tokens", "/tokens", "TOKENS"],
] as const;

/** Fast genvej i toppen mellem FX-terminalen, aktieskærmen, crypto, MIN KANT (egen handel), LAB, cockpittet, blindtesten, tidsmaskinen, heldmaskinen, lotberegneren og tokenforbruget */
export function ScreenTabs({ active }: { active: (typeof TABS)[number][0] }) {
  return (
    <nav className="screen-tabs" aria-label="Skærme">
      {TABS.map(([id, href, text]) => (
        <Link key={id} href={href} className={cls("screen-tab", active === id && "on")} aria-current={active === id ? "page" : undefined}>
          {text}
        </Link>
      ))}
    </nav>
  );
}
