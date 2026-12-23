# FTMO-QS-Journal

En lille MT5-service, der kun læser. Den skriver åbne positioner, lukkede handler og balancen til `MQL5/Files/FTMO-QS-journal.json`. Den kan ikke sende, ændre eller lukke en ordre.

`scripts/mt5-watch.mjs` læser filen på Mac'en og fører handlerne ind i journalen (`scripts/mt5-journal.mjs`).

## Sæt op
1. Læg `FTMO-QS-Journal.mq5` i `MQL5/Services` og oversæt den i MetaEditor.
2. I MT5: Navigator > Services > højreklik > Add service > `FTMO-QS-Journal`. Den starter selv sammen med MT5 bagefter.
3. Tilføj i `.env.local`: `MT5_LOGIN` (kontonummer), `MT5_ACCOUNT_ID` (kontoens id i `accounts`) og `MT5_SYNC_FROM` (ÅÅÅÅ-MM-DD, ældre handler springes over).
4. Kør `scripts/install-mac-jobs.sh`.

Uden servicen registreres EA'ens åbninger stadig fra MT5's log, men lukninger gør ikke.
