// MCP-serveren over stdio. stdout er KUN til protokollen; alt andet går til stderr.

import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { loadSession } from "./keychain";
import { createServer } from "./tools";

console.log = console.info = console.debug = console.error;

serveStdio(() => createServer({ session: () => loadSession() }), { onerror: (e) => console.error("[mcp]", e.name) });
