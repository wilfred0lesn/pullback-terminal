"use client";

import { useRef, useState } from "react";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("") || "?";

export function Avatar({ name, src, size = 28 }: { name: string; src: string | null; size?: number }) {
  return src ? (
    // Billedet er en data-URL fra vores egen database, aldrig en fremmed adresse
    // eslint-disable-next-line @next/next/no-img-element
    <img className="avatar" src={src} alt="" width={size} height={size} style={{ width: size, height: size }} />
  ) : (
    <span className="avatar ph" aria-hidden style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}>
      {initials(name)}
    </span>
  );
}

/** Beskær til kvadrat, skalér til 160 px og gem som JPEG. Billedet forlader ikke browseren, før formularen sendes. */
export async function fileToAvatar(file: File): Promise<string> {
  if (!/^image\//.test(file.type)) throw new Error("Vælg en billedfil (JPG, PNG eller WebP)");
  if (file.size > 15 * 1024 * 1024) throw new Error("Billedet er for stort (højst 15 MB)");
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error("Billedet kunne ikke læses. Prøv JPG eller PNG.");
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 160;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Browseren kunne ikke behandle billedet");
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 160, 160);
  bmp.close();
  for (const q of [0.85, 0.7, 0.55]) {
    const url = canvas.toDataURL("image/jpeg", q);
    if (url.length <= 70_000) return url;
  }
  throw new Error("Billedet kunne ikke gøres småt nok. Prøv et andet.");
}

export function AvatarPicker(props: { name: string; value: string | null; onChange: (v: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    try {
      props.onChange(await fileToAvatar(f));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Billedet kunne ikke bruges");
    }
  };
  return (
    <div className="avatar-pick">
      <Avatar name={props.name} src={props.value} size={64} />
      <div>
        <div className="avatar-btns">
          <button type="button" className="btn sm" onClick={() => input.current?.click()}>
            {props.value ? "SKIFT BILLEDE" : "VÆLG BILLEDE"}
          </button>
          {props.value && (
            <button type="button" className="btn sm" onClick={() => props.onChange(null)}>
              FJERN
            </button>
          )}
        </div>
        <div className="note">Valgfrit. Beskæres til et kvadrat.</div>
        {err && <div className="err">{err}</div>}
      </div>
      <input
        ref={input}
        id="avatar-file"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        aria-label="Profilbillede"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
