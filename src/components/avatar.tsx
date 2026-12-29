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
  if (!/^image\//.test(file.type)) throw new Error("Choose an image file (JPG, PNG or WebP)");
  if (file.size > 15 * 1024 * 1024) throw new Error("The image is too large (at most 15 MB)");
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error("The image could not be read. Try JPG or PNG.");
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 160;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("The browser could not process the image");
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 160, 160);
  bmp.close();
  for (const q of [0.85, 0.7, 0.55]) {
    const url = canvas.toDataURL("image/jpeg", q);
    if (url.length <= 70_000) return url;
  }
  throw new Error("The image could not be made small enough. Try another one.");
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
      setErr(e instanceof Error ? e.message : "The image could not be used");
    }
  };
  return (
    <div className="avatar-pick">
      <Avatar name={props.name} src={props.value} size={64} />
      <div>
        <div className="avatar-btns">
          <button type="button" className="btn sm" onClick={() => input.current?.click()}>
            {props.value ? "Change image" : "Choose image"}
          </button>
          {props.value && (
            <button type="button" className="btn sm" onClick={() => props.onChange(null)}>
              Remove
            </button>
          )}
        </div>
        <div className="note">Optional. Cropped to a square.</div>
        {err && <div className="err">{err}</div>}
      </div>
      <input
        ref={input}
        id="avatar-file"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        aria-label="Profile picture"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
