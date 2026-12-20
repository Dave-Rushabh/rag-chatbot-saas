# RAG chatbot as a service

A website owner signs in, uploads documents, and adds a chatbot to their website with one script tag. The bot answers only from those documents, shows the source and page, and says "I don't know" when it is not sure. The owner pays with credits. Website visitors never pay and need no account.

This is a portfolio project, built in five stages. It uses free tools only and is not deployed anywhere.

## What works today, and what does not

**Works today (stage 0, the setup)**

- A public page, and a dashboard page that needs sign-in with two-factor login (Clerk)
- An API that checks the sign-in token itself, with one protected route: `GET /v1/me`
- A database with eight tables, where PostgreSQL itself keeps each owner's rows separate
- A worker that runs one small job through a Redis queue to show that it is alive
- A widget loader: a small script with an integrity hash that opens a sandboxed iframe
- Docker images, GitHub Codespaces and automatic checks on every pull request

**Not built yet**

- Uploading documents, asking questions, or any AI answer
- The chat window, a server that hosts the widget, and website verification
- Credits, payments, usage charts, and everything else on the dashboard

The diagrams below show the full design. Dashed lines and the word "planned" mark parts that do not exist yet. The order of work is in [docs/roadmap.md](docs/roadmap.md).

**What has really been tested:** see the checks on the latest pull request. Clerk sign-in with a real account has to be tested by hand, with the checklist in [Set up Clerk](#set-up-clerk).

## Run it in GitHub Codespaces

You need no software on your laptop. The free 2-core machine is enough.

1. Do the steps in [Set up Clerk](#set-up-clerk) first. Without the keys, the website and API refuse to start.
2. On GitHub, choose **Code → Codespaces → Create codespace**. The first start takes a few minutes.
3. In the terminal, run `npm run up`. It builds and starts everything.
4. Open the **Ports** tab and open port 3000. Keep the port private.

| Command             | What it does                      |
| ------------------- | --------------------------------- |
| `npm run up`        | Build and start all containers    |
| `npm run logs`      | Show what the containers print    |
| `npm run down`      | Stop them and keep the data       |
| `npm run check`     | Formatting, lint, types and tests |
| `docker compose ps` | Show which containers are healthy |

Stop the codespace when you finish, because it uses your free hours while it runs.

### Run the tests

The tests use a real PostgreSQL and Redis, and create a new database for each test file.

```sh
npm run db:up
set -a; . ./.env; set +a
export TEST_DATABASE_URL="postgres://postgres:$POSTGRES_PASSWORD@127.0.0.1:5432/postgres"
export TEST_REDIS_URL="redis://:$REDIS_PASSWORD@127.0.0.1:6379"
npm run check
```

`npm run test:browser` needs Google Chrome, which GitHub Actions has and the codespace does not.

## Set up Clerk

Clerk handles sign-in. Use a **development** instance only: two-factor login is free there but needs a paid plan in production. The code refuses live keys, so this project must not be used for real customers as it is.

1. Create an account at [clerk.com](https://clerk.com) and create an application. Choose email as the sign-in method.
2. In the Clerk dashboard, open **Multi-factor**.
3. Turn on **Authenticator application** and **Backup codes**. Leave **SMS** off.
4. Turn on **Require multi-factor authentication**.
5. Open **API keys**. Copy the two keys into GitHub, never into a chat or a file: **GitHub → Settings → Codespaces → Secrets → New secret**. Give this repository access to both.
   - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` starts with `pk_test_`
   - `CLERK_SECRET_KEY` starts with `sk_test_`
6. If a codespace is already running, stop it and start it again, so that it gets the keys.

### Checklist: test sign-in by hand

- [ ] Open the website. The public page shows without sign-in.
- [ ] Open the dashboard while signed out. You are sent to the sign-in page.
- [ ] Create an account. Clerk asks you to set up an authenticator app.
- [ ] Before you finish that step, open `/dashboard` in the address bar. It must not open.
- [ ] Finish the setup. The dashboard shows your account id and 0 credits.
- [ ] Sign out and sign in again. Clerk asks for a code.
- [ ] If the dashboard says "Two-factor login is needed" right after the setup, sign out and in once. The API only accepts a session in which the second factor was used.

## How it is built

```mermaid
flowchart LR
  owner([Website owner]) --> web
  visitor([Website visitor]) -.-> frame
  subgraph docker[Docker Compose]
    web[web<br/>Next.js dashboard]
    api[api<br/>Express]
    worker[worker<br/>no internet access]
    pg[(PostgreSQL<br/>with pgvector)]
    redis[(Redis<br/>queue and limits)]
    files[(File volume<br/>planned)]
    ollama[Ollama<br/>used from stage 1]
  end
  frame[Chat iframe<br/>planned]
  clerk[Clerk<br/>owner sign-in]
  web --> api
  web --> clerk
  api -->|public keys| clerk
  api --> pg
  api --> redis
  worker --> redis
  worker --> pg
  frame -.-> api
  api -.-> ollama
  worker -.-> ollama
  worker -.-> files
```

| Folder            | What it is                                                                |
| ----------------- | ------------------------------------------------------------------------- |
| `apps/web`        | Public page and owner dashboard (Next.js)                                 |
| `apps/api`        | API (Express)                                                             |
| `apps/worker`     | Background jobs (BullMQ)                                                  |
| `apps/widget`     | The script that customers add to their website                            |
| `packages/shared` | Database access, migrations, settings, logging, and the swappable "ports" |

### Sign-in with two-factor login

```mermaid
sequenceDiagram
  actor Owner
  participant Web as web (Next.js)
  participant Clerk
  participant API as api (Express)
  participant DB as PostgreSQL
  Owner->>Web: Open /dashboard
  Web-->>Owner: Not signed in, go to /sign-in
  Owner->>Clerk: Email sign-in
  alt Two-factor login is not set up
    Clerk-->>Owner: Session is "pending", task setup-mfa
    Note over Web,API: A pending session counts as signed out
    Owner->>Clerk: Add authenticator app, save backup codes
  else Already set up
    Owner->>Clerk: Enter the code
  end
  Clerk-->>Owner: Active session
  Owner->>Web: Open /dashboard
  Web->>Web: Check the session on the server
  Web->>API: GET /v1/me with the session token
  API->>API: Check signature, issuer, expiry, origin, status and second factor
  API->>DB: Set the owner for this transaction, then read
  DB-->>API: Only this owner's rows
  API-->>Web: Account
  Web-->>Owner: Dashboard
```

### The life of one chat reply (planned, stages 1 to 4)

```mermaid
sequenceDiagram
  actor Visitor
  participant Frame as Chat iframe
  participant API
  participant DB as PostgreSQL
  participant Model
  Visitor->>Frame: Asks a question
  Frame->>API: Question with a short-lived token
  API->>API: Check token and visitor limits
  API->>DB: Reserve 1 credit, from the batch that expires first
  alt No credits left
    API-->>Frame: Show a contact form
  else Credit reserved
    API->>DB: Find passages of this bot only
    API->>Model: Question and passages
    alt Answer found in the passages
      API->>DB: Mark the credit as spent
      API-->>Frame: Answer with source and page
    else Not sure, or the call failed
      API->>DB: Refund the credit
      API-->>Frame: "I don't know", or a short error
    end
  end
```

### The widget on a customer's website

The loader works today and is tested in a real browser. The chat frame and the verification step are planned for stage 3.

```mermaid
sequenceDiagram
  participant Page as Customer's page
  participant Browser
  participant Ours as Our origin
  participant Frame as Chat iframe
  Page->>Browser: Script tag with integrity hash
  Browser->>Ours: Get /widget/1.0.0/loader.js
  Ours-->>Browser: File
  alt The file differs from the hash
    Browser--xPage: Blocked, nothing runs
  else The hash matches
    Browser->>Page: Run the loader
    Page->>Frame: Open a sandboxed iframe on our origin
    Frame->>Page: Message "ready" or "resize"
    Page->>Page: Check origin, source and exact shape
    Frame->>Ours: Planned: is this website verified for this bot?
    Ours-->>Frame: Planned: short-lived visitor token
  end
```

### Main tables

```mermaid
erDiagram
  owners ||--o{ bots : has
  owners ||--o{ credit_batches : has
  owners ||--o{ audit_log : has
  bots ||--o{ allowed_sites : "may run on"
  bots ||--o{ documents : "answers from"
  documents ||--|{ document_versions : has
  credit_batches ||--o{ credit_ledger : "changes of"
  owners {
    uuid id PK
    text clerk_user_id UK
  }
  bots {
    uuid id PK
    uuid owner_id FK
    text name
  }
  allowed_sites {
    uuid owner_id FK
    uuid bot_id FK
    text origin
    text status
  }
  documents {
    uuid id PK
    uuid owner_id FK
    uuid bot_id FK
    text title
  }
  document_versions {
    uuid owner_id FK
    uuid document_id FK
    int version
    uuid storage_key
    text status
  }
  credit_batches {
    uuid id PK
    uuid owner_id FK
    int remaining
    timestamptz expires_at
  }
  credit_ledger {
    uuid owner_id FK
    uuid batch_id FK
    text kind
    int amount
    text idempotency_key
  }
  audit_log {
    uuid owner_id FK
    text action
    jsonb details
  }
```

## Design decisions

- **The database enforces customer separation.** Each request runs in a transaction that names its owner, and row-level security hides all other rows. A query with a forgotten `WHERE` still leaks nothing. The app's database role owns no tables, so it cannot switch this off.
- **Foreign keys include the owner.** PostgreSQL ignores row-level security when it checks foreign keys. Without `owner_id` in the key, an owner could link a document to another owner's bot.
- **The API checks the token itself.** It does not trust the dashboard. It also requires that the second factor was used, so two-factor login stays required even if someone turns off the setting in Clerk.
- **The app role cannot create credits or verify a website.** Those permissions are added in the stage that needs them.
- **Swappable parts.** The model, vector store, file storage, queue and payments sit behind small interfaces in `packages/shared/src/ports.ts`. Only the fake model has an implementation today.
- **A fake model for tests.** It returns the passage that shares the most words with the question. It is not AI, and no quality number will ever be based on it.
- **The widget loader is tiny.** An integrity hash works only for a file that never changes, so the parts that will change live in the iframe.
- **A small migration runner** instead of a library: about 60 lines that are easy to explain.

## Security summary

The threat model, with the status of each protection, is in [docs/security.md](docs/security.md). It is a self-review by the builder, not an independent audit.

The main limits today: an integrity hash does not protect the iframe's own files, Docker base images are pinned by version and not by digest, and the API has no request limit yet.

## Cost

Everything here is free to run: GitHub Actions and Codespaces within the monthly free hours, Clerk in development mode, and open-source containers. No cloud resources are created. Running this for real customers would cost money, at least for hosting, an AI model, and a Clerk plan with two-factor login.
