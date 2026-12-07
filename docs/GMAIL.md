# Connect Gmail

1. In Google Cloud, enable the Gmail API and configure the OAuth consent screen. If the app is in Testing, add your sending Gmail account as a test user.
2. Create a **Web application** OAuth client. Add the exact authorized redirect URI `http://localhost:5173/api/gmail/callback`. Use the matching application origin in production.
3. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `INTEGRATION_ENCRYPTION_KEY` in the app’s server-side `.env`. Generate the encryption key with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` and keep the key with your deployment secrets. Reconnect Gmail if the key is replaced.
4. Restart the app. Under **Workspace settings → Gmail**, click **Connect Gmail** and grant the requested permissions.
5. Use a lead with an inbox you control. Generate and approve its draft, then open **Approvals → Approved → Review → Send approved email**. Check the sender and recipient before selecting **Confirm send**.

Gmail access uses the send scope and a verified account email. Refresh tokens are encrypted at rest and scoped to the workspace. Disconnecting removes the workspace’s stored credential. To revoke the Google grant, remove the app from your Google Account third-party connections as well.

An approval stores the reviewed content and recipient. An explicit send locks that revision against concurrent sends. A Gmail success response is recorded as **Sent** and signifies provider acceptance. If the outcome is ambiguous, use Gmail’s **Sent** folder to reconcile the result. LeadFlow blocks resending that revision to avoid a duplicate. A server interruption can leave the revision in **Sending**, which also requires reconciliation.

- [Google OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server)
- [Gmail messages.send reference](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send)
