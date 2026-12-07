# LeadFlow AI implementation plan

## MVP and phase gates

1. Foundation. A user registers into a private workspace, signs back in, captures and manages leads, records notes and follow-up dates, moves leads through a pipeline, and sees database-backed dashboard metrics. Acceptance requires cross-workspace isolation, duplicate protection, authenticated ingestion, real metrics, and passing API tests, type checks, lint and build.
2. AI. Validate Gemini output, preserve unknown fields, derive classification from score, support overrides, and require explicit approval before sending any generated draft.
3. Automation. Implement n8n workflows, credential management, execution history and bounded retries. Record actual integration outcomes and ensure idempotent side effects.
4. Release. Add analytics, isolated demo workspaces, deployment validation, security review and portfolio case study.

## Architecture

React and TanStack Query call the same-origin Express API through Vite locally and Nginx in deployment. Mongoose persists users, workspaces, sessions and leads. Shared Zod contracts validate lead input. One private workspace per account establishes the Phase 1 permission boundary. Every lead read or mutation includes the authenticated workspace ID. Sessions use signed JWT cookies backed by revocable database records. Mutating browser calls require a same-origin check and a custom request header.

Workspace records store the business name and a hashed ingestion token. Users have a globally unique normalized email. Sessions store an expiry indexed for TTL cleanup. Leads have a unique workspace/email index and indexes for pipeline and follow-ups. Notes and activity are embedded with each lead.

## API

- `POST /api/auth/register|login|logout`, `GET /api/auth/me`
- `GET|POST /api/leads`, `GET|PATCH|DELETE /api/leads/:id`, `POST /api/leads/:id/notes`
- `GET /api/dashboard`, `POST /api/workspace/ingestion-token`
- `GET|POST /api/capture/:workspaceId`, `POST /api/ingest/:workspaceId`

## Credentials and provisioning

Phase 1 needs MongoDB and a deployment-generated JWT secret. Phase 2 needs a Gemini API key and model configuration. Phase 3 needs n8n deployment and webhook secrets, authorized Google OAuth credentials and scopes, a spreadsheet, and a Telegram bot token and chat ID. Production also needs HTTPS and a credential encryption key before storing OAuth tokens.

## Phase 1 checkpoint

Implemented registration, login, logout, revocable sessions, one private workspace per account, database-backed overview, lead CRUD and activity history, public capture, token-authenticated idempotent ingestion, filtering, pagination, manual classification, follow-up scheduling, and the sales pipeline. The pipeline supports pointer drag and drop and a keyboard-accessible stage selector.

Verification passed for TypeScript, ESLint, the production frontend build and three MongoDB-backed API tests. Browser smoke testing verified workspace registration, lead creation, updates to overview counts and source distribution, and pipeline moves with the stage selector. Pointer drag and drop has not been browser-tested.

Local setup requires MongoDB and a generated signing secret. AI scoring, approvals, external integrations, automation metrics, a seeded demo, and production deployment remain in phases 2–4. Phase 1 uses real lead records and displays metrics supported by those records.

## Phase 2 checkpoint

Implemented operator-triggered Gemini qualification and email drafting, per-workspace scoring weights and email preferences, explicit unknowns for ungrounded extracted fields, manual score overrides, and an approval center with revision-checked editing, regeneration, rejection and approval. Dashboard approval totals come from stored pending drafts. Approved content and its recipient are frozen for a future authenticated send operation. Automatic qualification at ingestion and Gmail shipping are Phase 3 work.

TypeScript, ESLint, and the production build passed. Five MongoDB-backed integration tests passed, including two Phase 2 tests using simulated Gemini responses at the provider boundary. The development API health check passed. Live provider verification is pending a configured key. Use a fictional inquiry for the first live test.

## Phase 3 checkpoint

Implemented the Gmail slice with workspace-scoped OAuth, encrypted refresh tokens, connection status, and explicit sending of an approved draft revision. A database claim prevents duplicate send attempts and ambiguous outcomes require reconciliation. Live Google authorization and test delivery require configured OAuth credentials and a mailbox owner to authorize access. n8n, Google Sheets, Telegram, and follow-up automation remain open.

### Built-in qualification worker

New public-form and authenticated-webhook leads can be qualified by a MongoDB-backed worker. Enable automatic qualification in each workspace's AI preferences. The job is inserted with the lead and claimed atomically. Temporary errors use bounded retries. Existing leads and leads entered manually use the manual qualification action. Email draft generation remains click-only. The built-in worker replaces n8n for this milestone. Follow-up reminders, execution history, Sheets, and Telegram are pending.

### Follow-up reminders and qualification history

Implemented due and upcoming follow-up views, dashboard counts, and explicit completion recorded in lead activity. Added workspace-scoped qualification history with status filters, attempt counts and timestamps. Reminders are in-app. Qualification history is tied to the lead's lifecycle, and older jobs may have blank timestamps. Sheets sync and Telegram alerts remain pending.

### Sheets and Telegram

Added optional Google Sheets snapshot export and Telegram hot-lead alerts after automatic qualification. Both destinations are bound to one configured workspace per deployment. Automation history records attempts, provider acceptance, and failures. Sheets retries reuse their reserved row and unclear Telegram outcomes require reconciliation. Live verification requires configured destinations. Draft generation stays click-only.

### Local demo data

Added a repeatable local seed command for a separate fictional workspace with leads across all pipeline stages, seeded qualification results, due and upcoming follow-ups, and example drafts. One-click demo access is development-only. External sends, live AI actions, and public ingestion are disabled for this workspace. A public portfolio deployment remains pending.
