# Deploy LeadFlow AI

The root Dockerfile builds the React frontend and Express API into one container. The API serves the SPA and JSON endpoints on the same origin. Production sessions require HTTPS. Use a managed MongoDB database or a private authenticated MongoDB server.

1. Connect the GitHub repository to a Docker-capable host and deploy the `main` branch using the root Dockerfile.
2. Configure `MONGO_URI`, a new `JWT_SECRET` of 32 or more characters, `NODE_ENV=production`, and `APP_ORIGIN=https://leadflow.omeebalar.in` as runtime values. Use the host's assigned port if it provides one. Use `TRUST_PROXY=1` only when requests reach the app through one trusted proxy.
3. Set the service's health check path to `/api/health`. Add `leadflow.omeebalar.in` as the custom domain and create the DNS record supplied by the host. Finish HTTPS verification.
4. Check `/api/health`, open `/login` directly, and verify registration and sign-in with a deployment test account.

Set Gemini, Gmail, Google Sheets, and Telegram credentials only when you want those integrations enabled. For Gmail, register `https://leadflow.omeebalar.in/api/gmail/callback` on the intended Google OAuth client. The local demo account and local database stay on the Mac. The public demo and `/doc` are separate release work.
