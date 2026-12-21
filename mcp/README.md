# Ask Claude about your trading terminal

MCP is a standard way for Claude to use other programs. This small program runs on your Mac and lets Claude read your trading terminal, so you can ask "what should I do now?" instead of opening it yourself. It can only read: it cannot trade, change accounts or touch MT5.

## Set it up

Run this in Terminal, starting in the project's folder. You need Node 22 or newer (`node -v`).

1. Download what the program needs:

   ```sh
   cd mcp
   npm ci
   ```

2. Log in. You will be asked for the terminal's address, a username and a password. The password is not shown while you type.

   ```sh
   npm run login
   ```

   Type the password carefully: too many wrong attempts block your whole home network for 15 minutes.

3. Tell Claude Code that the program exists. Run this while still in the `mcp` folder:

   ```sh
   claude mcp add --scope user pullback-terminal -- "$(command -v node)" "$PWD/start.mjs"
   ```

4. Restart Claude Code and ask, for example: "What does my trading terminal say I should do now?"

### Claude Desktop

Open Settings, Developer, Edit Config. Run this line in the `mcp` folder and paste the result into the file. If the file already has `mcpServers`, only add the `pullback-terminal` entry to it.

```sh
node -p 'JSON.stringify({mcpServers:{"pullback-terminal":{command:process.execPath,args:[process.cwd()+"/start.mjs"]}}},null,2)'
```

Quit Claude Desktop completely and open it again.

## What Claude can read

| Tool | What it gives |
| --- | --- |
| `get_overview` | What to do now, trading hours, and how fresh the data is |
| `get_signals` | New signals and lot size per account |
| `get_accounts` | Buffer, loss limits, chance of passing and open positions |
| `get_mt5_status` | Whether MT5 can trade by itself right now (owner only) |
| `get_news` | Latest headlines, optionally for one currency |
| `calculate_lots` | Lot size with the terminal's own formula |

Claude also gets the terminal's caveats and the age of the data. The overview is reused for up to 60 seconds.

The terminal's server writes in Danish. Known texts are translated here. A text the program does not know is passed on in a field ending in `original_danish`, so no caveat is lost.

## Good to know

- Everything Claude reads here becomes part of your conversation and is sent to Anthropic: balance, positions and account names.
- Only the login cookie and the address are stored, in the Mac's Keychain under `pullback-terminal-mcp`. The password is never stored. Other programs running as you on the Mac could in principle read the cookie.
- A login lasts 30 days. If Claude says you must log in again, run `npm run login` in the `mcp` folder.
- `npm run logout` deletes the login from this Mac. Other devices stay logged in.
- If you move the project folder, repeat step 3. First run `claude mcp remove --scope user pullback-terminal`.

## Tests

```sh
npx tsx --test tests/mcp.test.ts                       # from the project folder
MCP_KEYCHAIN_TEST=1 npx tsx --test tests/mcp.test.ts   # also the Keychain, with a test item that is deleted again
npm --prefix mcp run typecheck
```
