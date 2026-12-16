// Web worker: kører passSensitivityProgressive væk fra UI-tråden og sender hvert trin tilbage.
import { passSensitivityProgressive, type PassSensRequest } from "./passSensJob";

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<PassSensRequest>) => void) | null;
  postMessage: (m: unknown) => void;
};

ctx.onmessage = (ev) => {
  try {
    for (const u of passSensitivityProgressive(ev.data)) ctx.postMessage(u);
  } catch (e) {
    ctx.postMessage({ kind: "error", message: e instanceof Error ? e.message : String(e) });
  }
};
