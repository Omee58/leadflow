# LeadFlow AI

LeadFlow AI is a CRM for small teams that need one place to capture inquiries, manage deals, and schedule follow-ups. The CRM includes Gemini-assisted lead qualification and an email draft approval center. Gmail delivery is available after OAuth setup. Workflow automation is scheduled in the [project plan](PROJECT_PLAN.md).

## Run locally

Requires Node.js 22.12+ and a local or hosted MongoDB instance. The included Compose file provides a loopback-only development database.

```sh
docker compose up -d mongo
npm ci
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Set `JWT_SECRET` in `.env` to the generated value. Set `MONGO_URI` if you use an existing database. Then run `npm run dev` and open [the local app](http://localhost:5173). Register to create a private workspace. Add a lead, move it through the pipeline, and schedule a follow-up to populate your overview. Workspace settings provides a shareable capture form and webhook token rotation.

## Configure Gemini

Set `GEMINI_API_KEY` in the project’s local `.env`. Optionally set `GEMINI_MODEL` to a model your project can access that supports structured output. The default is `gemini-3.8-flash`. Restart the API after changing `.env`.

In **Workspace settings**, set your services, scoring weights, email tone, and signature. Open a lead and choose **Qualify lead** or **Generate email draft**. Running these actions sends the inquiry and the required lead or workspace context to Gemini. A human can override a qualification score with a reason. The **Approvals** screen supports editing, regeneration, rejection and approval. Approval saves a decision and the reviewed content. For explicit delivery through Gmail, follow the [Gmail setup guide](docs/GMAIL.md).

## Checks

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

The integration tests use a temporary MongoDB instance and may download its binary on the first run. Set `LEADFLOW_TEST_MONGO_URI` to use an existing MongoDB server. The tests use a randomly named temporary database and drop it afterward.

## Architecture and API

```mermaid
flowchart LR
    UI[React workspace] -->|Same-origin JSON API| API[Express]
    CAP[Public capture form] --> API
    EXT[Authorized webhook client] --> API
    API -->|Mongoose| DB[(MongoDB)]
    DB --> USERS[Users and workspaces]
    DB --> SESS[Revocable sessions]
    DB --> LEADS[Leads, notes and activity]
```

- `apps/web` contains the React app, lead table, accessible pipeline controls, settings, charts, and public capture form.
- `apps/api` contains authentication, validation, workspace-scoped routes, and database models.
- `packages/shared` contains lead validation and shared response types.
- [Phase 1 API reference](docs/API.md) covers request shapes, metrics, session requirements, and idempotency.

Production hosting is planned for Phase 4. Use HTTPS, a same-origin reverse proxy, a private authenticated database, and a deployment-generated signing secret. Enable `TRUST_PROXY=1` only when Express receives traffic through one trusted reverse proxy. In production, session cookies require HTTPS.

## Local demo data

Run `npm run seed:demo` against your development database, then click **Explore demo workspace** on the sign-in screen. The script adds fictional leads, scores, drafts, and reminders to a separate workspace. It skips matching lead records on repeat runs. The demo uses a shared local workspace and disables external actions. The demo sign-in is available only in development.
