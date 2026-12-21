// Kun til tests/mcp.test.ts: samme server, men med en indsat session i stedet for nøgleringen.

import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer } from "../src/tools";

const { TEST_SERVER: server, TEST_COOKIE: cookie, TEST_TIMEOUT_MS: timeout } = process.env;

serveStdio(() => createServer({ session: async () => (server && cookie ? { server, cookie } : null), timeoutMs: Number(timeout) || undefined }));
