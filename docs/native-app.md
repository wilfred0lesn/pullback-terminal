# Apps for Mac and iPhone: login, sessions and limits

## Login
The app logs in at the same place as the website. The owner only types the terminal's password. Invited users also type their username.
The server answers with a key (the `qs_session` cookie), which the app stores in the Keychain. The password is not stored.

The key is valid for 30 days from login. It is not extended when the app is used, so you have to log in again about once a month.

After 8 wrong attempts from the same network, login is blocked until 15 minutes have passed. Mac, iPhone and browser on the same Wi-Fi share the 8 attempts. If you are already logged in, the block does not affect you.

## Log out
"Log out" only deletes the key on the device you are using. Other devices are still logged in, and a copy of the key still works until the 30 days are over.

## How often the app asks

| Data | The app asks | The server's limit per user |
| --- | --- | --- |
| Overview | every 60 seconds | 20 in a row, then 12 per minute |
| News | every 3 minutes | 20 in a row, then 12 per minute |
| MT5 status (owner only) | every 15 seconds | none |

All your devices share the limit. Mac, iPhone and website together use about 2.5 calls per minute for the overview, so there is plenty of room.
If the server says "too many requests", the app waits the number of seconds the server asks for. You are not logged out.

The three calls use no Twelve Data credits. The "FX terminal" page inside the app can: it is the ordinary website and fetches new prices itself when they are old. The cap is 15 fetches per day for all devices and users combined.

## If the phone is lost

**The owner**
1. Mark the phone as lost in Apple's Find My.
2. Open the project in Vercel and find Environment Variables. Set `OWNER_SESSION_VERSION` for Production to a higher whole number. If it does not exist, create it with the value `1`.
3. Deploy again (Redeploy). The change only takes effect when the new version is live.
4. Log in again on your other devices. All of the owner's old keys are now invalid.

It is not enough to press "Log out" on another device or to only change the password. The old keys still work. Also change `TERMINAL_PASSCODE` if others may have seen the password.

**Invited user**
1. Log in on the website, open the profile, and press the button that logs out all devices ("LOG UD PÅ ALLE ENHEDER" on the website).
2. The other devices lose access within about a minute.
3. If it does not work, contact the owner. The button requires the `session_version` column to exist in the database.
