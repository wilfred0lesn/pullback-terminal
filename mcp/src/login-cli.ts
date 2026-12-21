// `npm run login` og `npm run logout`. Køres af brugeren selv i Terminal.

import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { normalizeServer } from "./client";
import { deleteSession, loadSession, saveSession } from "./keychain";
import { login } from "./login";

async function ask(question: string, hidden = false): Promise<string> {
  // Skjult: readline skriver til en strøm, der smider alt væk, så hverken tegn eller længde ses
  const output = hidden ? new Writable({ write: (_c, _e, done) => done() }) : process.stdout;
  if (hidden) process.stdout.write(question);
  const rl = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  rl.on("SIGINT", () => {
    process.stdout.write("\nCancelled.\n");
    process.exit(130);
  });
  try {
    return await rl.question(hidden ? "" : question);
  } finally {
    rl.close();
    if (hidden) process.stdout.write("\n");
  }
}

async function main() {
  if (process.argv[2] === "logout") {
    console.log((await deleteSession()) ? "The login was deleted from this Mac. Other devices and the browser are still logged in." : "There was no login stored on this Mac.");
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Run login directly in Terminal, so the password can be hidden.");

  const old = (await loadSession().catch(() => null))?.server;
  const typed = await ask(old ? `Trading terminal address [${old}]: ` : "Trading terminal address (https://...): ");
  const server = normalizeServer(typed.trim() || old || "");
  if (!server) throw new Error("The address is not valid. It must start with https:// (http only works for localhost).");
  const username = await ask("Username (press Enter if you are the owner): ");
  const passcode = await ask("Password (not shown): ", true);
  if (!passcode) throw new Error("You did not type a password.");
  await saveSession(await login({ server, username, passcode }));
  console.log("You are logged in. The login is stored in the Mac's Keychain. The password is not stored.");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "Something went wrong.");
  process.exitCode = 1;
});
