# Google Sheets and Telegram setup

Both integrations are optional. In **Workspace settings → Google Sheets and Telegram**, copy the workspace ID into `OUTBOUND_WORKSPACE_ID` in the Desktop project's `.env`. This binds the server credentials to one CRM workspace. Enable automatic qualification in that workspace's AI preferences. Restart the API after editing `.env`.

## Google Sheets

1. Enable the Google Sheets API in Google Cloud and create a dedicated service account. Generate its JSON key for this local installation. Store the key outside the repository with restricted permissions.
2. Create a **fresh spreadsheet** and a tab named exactly `LeadFlow Leads`. Share the spreadsheet with the service account email as an Editor. Keep the tab dedicated to LeadFlow AI. Use a separate tab for reports and sorting.
3. In row 1, columns A to H, place these headings in order: Lead ID, Captured at, Name, Email, Company, Source, Classification, Score.
4. Set `SHEETS_SPREADSHEET_ID` to the ID between `/d/` and `/edit` in the spreadsheet URL. Set `SHEETS_SERVICE_ACCOUNT_FILE` to the absolute path to the service account JSON file.
5. Submit a fresh fictional lead through the public form. After automatic qualification, check the spreadsheet and **Automation history → Google Sheets**.

The worker exports one snapshot per newly qualified lead. It reserves a row in MongoDB and retries the same spreadsheet range with raw cell values. The tab must keep its row positions. Avoid inserting, deleting, or sorting rows in that tab. Use a fresh spreadsheet ID if setting up a new destination or rebuilding on a different database. Expand the tab's row capacity before it fills. Existing and manually qualified leads are outside this automatic export.

- [Google service accounts](https://developers.google.com/identity/protocols/oauth2/service-account)
- [Google Sheets values.update](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/update)

## Telegram

1. Create a bot through Telegram's **@BotFather**. Start a private conversation with your bot or add it to the group designated for LeadFlow alerts.
2. Set `TELEGRAM_BOT_TOKEN` to the bot token and `TELEGRAM_CHAT_ID` to the numeric chat ID. For a new bot, find the chat ID in a `getUpdates` response after sending a message to the bot from the target chat. Keep the token on the API server.
3. Submit a fictional inquiry that matches a configured workspace service. If automatic qualification scores it Hot, check the target chat and **Automation history → Telegram**.

Telegram messages contain the score and a link to the authenticated lead page. For localhost deployments, the link works on the machine running LeadFlow AI. When Telegram leaves delivery ambiguous, LeadFlow records **Unconfirmed** and avoids repeating the request.

- [Telegram Bot API](https://core.telegram.org/bots/api#sendmessage)
