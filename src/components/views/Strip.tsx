// Dagens første opgave som én linje, og hvor mange der er mere, på de blade, hvor den ikke selv er tegnet. En handling er omvendt, så den ikke kan overses.
import { cls } from "@/lib/format";
import { useToday } from "../terminal/TerminalSheet";
import type { Term } from "./ctx";

export function Strip({ t, always }: { t: Term; /** Vis også, når der intet er at gøre */ always?: boolean }) {
  const { kind, tag, text, more } = t.banner;
  const alarms = useToday(t).notes.filter((n) => n.alarm);
  // En brudt grænse eller en handel uden stop står før alt andet, også når der intet er at gøre
  if (alarms.length) {
    const say = `${alarms[0].text}${kind === "act" ? ` Next: ${text}.` : ""}`;
    const rest = alarms.length - 1 + more;
    return (
      <button type="button" title={say} className="strip is-alarm" onClick={() => t.showView("overblik")}>
        <b>{alarms[0].title}</b>
        <span>{say}</span>
        {rest > 0 && <i>+{rest} more</i>}
        <em>Overview</em>
      </button>
    );
  }
  if (kind !== "act" && !always) return null;
  return (
    <button type="button" title={text} className={cls("strip", `is-${kind}`)} onClick={() => t.showView("overblik")}>
      <b>{tag}</b>
      <span>{text}</span>
      {more > 0 && <i>+{more} more</i>}
      <em>Overview</em>
    </button>
  );
}
