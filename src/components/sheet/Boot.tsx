import type { ReactNode } from "react";

// Et tomt ark: kanten, sidens navn, én sætning og et tomt tegningshoved. Vises, mens siden hentes, og når noget går galt. Ingen opdigtede fremskridt.
export function Boot({ title, lines, role = "status", children }: { title: string; lines: string[]; role?: "status" | "alert" | "main"; /** Knapper til at komme videre */ children?: ReactNode }) {
  return (
    <div className="sheet sheet-lang sheet-boot" role={role}>
      <header className="hr">
        <div className="hr-t">
          <h1>{title}</h1>
          {lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
      </header>
      <div className="boot-act">{children}</div>
      <div className="boot-tb" aria-hidden>
        <span>Pullback Terminal</span>
        <span>{title}</span>
      </div>
    </div>
  );
}
