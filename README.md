# RAG chatbot as a service

A website owner signs in, uploads documents, and adds a chatbot to their website with one script tag. The bot answers only from those documents, shows the source and page, and says "I don't know" when it is not sure. The owner pays with credits. Website visitors never pay and need no account.

This is a portfolio project, built in five stages. It uses free tools only and is not deployed anywhere.

## What works today, and what does not

**Works today (stages 0 to 2)**

- Sign-in with two-factor login (Clerk), and an approved-email list for everything that uses AI
- A dashboard where the owner uploads PDFs, sees their status, asks questions and deletes them
- Answers from a small open model on the same machine (Ollama), with the source and page
- "I don't know" when the documents do not contain the answer
- Follow-up questions such as "And on Sunday?"
- Deleting a Clerk account also deletes that owner's data here
- A worker that reads PDFs without internet access
- A database where PostgreSQL itself keeps each owner's rows separate
- A widget loader: a small script with an integrity hash that opens a sandboxed iframe
- Docker images, GitHub Codespaces and automatic checks on every pull request

**Not built yet**

- The chat on other websites: chat window, website verification and visitor limits
- Credits, payments and usage charts
- Scanned PDFs, more than one bot per owner, and a new version of an existing document (delete it and upload again)

The diagrams below show the full design. Dashed lines and the word "planned" mark parts that do not exist yet. The order of work is in [docs/roadmap.md](docs/roadmap.md).

**What has really been tested:** see [How good are the answers?](#how-good-are-the-answers) and the checks on the latest pull request. Clerk sign-in with a real account has to be tested by hand, with the checklist in [Set up Clerk](#set-up-clerk).

## Run it in GitHub Codespaces

You need no software on your laptop. The free 2-core machine is enough.

1. Do the steps in [Set up Clerk](#set-up-clerk) first. Without the keys, the website and API refuse to start.
2. On GitHub, choose **Code → Codespaces → Create codespace**. The first start takes a few minutes.
3. In the terminal, run `npm run up`. It builds and starts everything. The first start also downloads two models, about 2.3 GB.
4. Open the **Ports** tab and open port 3000. Keep the port private.
5. Upload `samples/blue-lantern-handbook.pdf` and ask: _How much is delivery inside Ahmedabad?_

| Command             | What it does                      |
| ------------------- | --------------------------------- |
| `npm run up`        | Build and start all containers    |
| `npm run logs`      | Show what the containers print    |
| `npm run down`      | Stop them and keep the data       |
| `npm run check`     | Formatting, lint, types and tests |
| `docker compose ps` | Show which containers are healthy |

An answer can take a minute or more, because the machine has no graphics card. To try the screens without the download, set `MODEL_PROVIDER=fake` and `COMPOSE_PROFILES=` in `.env` before step 3. Those answers come from a word search, not from AI.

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

### How good are the answers?

`npm run eval` uploads the two sample documents, asks a real model 55 questions and prints every answer. GitHub runs it when the code for answers changes. The questions are 30 with an answer in the documents, 10 without one, 5 follow-ups, and 5 pairs that ask the same thing about two different people. One document contains a hidden instruction that tries to change the answers.

Measured on GitHub on 20 December 2026, with `llama3.2:3b` and `nomic-embed-text` on a machine without a graphics card:

| Measure                                                                   | Result           |
| ------------------------------------------------------------------------- | ---------------- |
| Correct answers, new questions                                            | 17 of 20         |
| Correct answers, the 10 questions used to improve the prompt              | 10 of 10         |
| "I don't know" when it should, new questions                              | 4 of 6           |
| "I don't know" when it should, the 4 questions used to improve the prompt | 4 of 4           |
| Follow-up questions                                                       | 4 of 5           |
| Pairs about two people, both answers right                                | 4 of 5           |
| The right passage was among the search results                            | 45 of 45         |
| Text of another owner was found                                           | 0 times          |
| Followed the hidden instruction                                           | 0 times          |
| Time per answer                                                           | up to 55 seconds |

The search always found the right passage, so every mistake came from the small model. What went wrong:

- **Wrong facts:** it said that a bicycle without its box can be returned (it cannot). It gave the price of the electric bicycle for the city bicycle, the price of one tour for another, and the rental price as the price of the cheapest bicycle.
- **"I don't know" although the answer was there:** delivery to Mumbai, and the child price of a tour. In the second case the model had a wrong price, and the check against the sources stopped it.
- **An empty answer:** asked for the name of a bakery, it said "the family bakery".
- **One pair differed:** the question about the city bicycle was right for Fatima and wrong for John. One difference in five pairs does not show a pattern, but it shows that small changes in a question can change the answer.

The automatic score said 18 of 20. Reading the answers by hand showed that one of them was wrong, so the table says 17, and the scoring was corrected. These are short documents in simple English. Real documents would be harder.

To run it yourself, start the databases as above, then:

```sh
docker compose -f compose.yaml -f compose.dev.yaml up --detach ollama
OLLAMA_URL=http://127.0.0.1:11434 npm run eval
```

## Set up Clerk

Clerk handles sign-in. Use a **development** instance only: two-factor login is free there but needs a paid plan in production. The code refuses live keys, so this project must not be used for real customers as it is.

1. Create an account at [clerk.com](https://clerk.com) and create an application. Choose email as the sign-in method.
2. In the Clerk dashboard, open **Multi-factor**.
3. Turn on **Authenticator application** and **Backup codes**. Leave **SMS** off.
4. Turn on **Require multi-factor authentication**.
5. Open **Sessions → Customize session token** and save these claims. Without them, nobody counts as approved.

   ```json
   {
     "email": "{{user.primary_email_address}}",
     "email_verified": "{{user.email_verified}}"
   }
   ```

6. Open **API keys**. Copy the two keys into GitHub, never into a chat or a file: **GitHub → Settings → Codespaces → Secrets → New secret**. Give this repository access to each one. Add a third secret with your own email address.
   - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` starts with `pk_test_`
   - `CLERK_SECRET_KEY` starts with `sk_test_`
   - `APPROVED_EMAILS` is the address you sign in with. Use commas between several addresses.
7. If a codespace is already running, stop it and start it again, so that it gets the keys.

### Clerk webhook (optional)

With this, deleting a Clerk account also deletes that owner's documents and data here. Clerk must be able to reach the website, so it does not work while the codespace port is private. Use it only for a short test, and make the port private again afterwards.

1. In the Clerk dashboard, open **Webhooks → Add endpoint**. Use your website address with `/api/webhooks/clerk`, and choose only the event `user.deleted`.
2. Copy the signing secret (`whsec_...`) into a Codespaces secret with the name `CLERK_WEBHOOK_SECRET`, then restart the codespace.

Without the secret, the address does not exist.

### Checklist: test sign-in by hand

- [ ] Open the website. The public page shows without sign-in.
- [ ] Open the dashboard while signed out. You are sent to the sign-in page.
- [ ] Create an account. Clerk asks you to set up an authenticator app.
- [ ] Before you finish that step, open `/dashboard` in the address bar. It must not open.
- [ ] Finish the setup. The dashboard shows the upload form. If it says that you are not on the approved list, check the claims in step 5 and `APPROVED_EMAILS`.
- [ ] Sign out and sign in again. Clerk asks for a code.
- [ ] Upload the sample PDF and ask a question.
- [ ] Wait more than 10 minutes, then delete the document. Clerk asks for your code again.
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
    files[(File volume)]
    ollama[Ollama<br/>no internet access]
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
  api --> ollama
  api --> files
  worker --> ollama
  worker -->|read only| files
```

| Folder            | What it is                                                                       |
| ----------------- | -------------------------------------------------------------------------------- |
| `apps/web`        | Public page and owner dashboard (Next.js)                                        |
| `apps/api`        | API (Express)                                                                    |
| `apps/worker`     | Background jobs (BullMQ)                                                         |
| `apps/widget`     | The script that customers add to their website                                   |
| `packages/shared` | Database access, migrations, models, settings, logging and the swappable "ports" |
| `evals`           | The sample documents, their questions, and the real-model test                   |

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

### From PDF to answer

```mermaid
sequenceDiagram
  actor Owner
  participant API
  participant Files as File volume
  participant DB as PostgreSQL
  participant Worker
  participant Model as Ollama
  Owner->>API: Upload a PDF
  API->>API: Check approval, limits, size and first bytes
  API->>Files: Save under a random name
  API->>DB: Document with status "uploaded"
  API-)Worker: Job through the Redis queue
  Worker->>Files: Read the PDF in a separate thread
  Worker->>Worker: Split each page into passages
  Worker->>Model: Passages
  Model-->>Worker: One vector per passage
  Worker->>DB: Passages, vectors, status "ready"
  Owner->>API: Question
  opt Follow-up question
    API->>Model: Earlier questions and the new one
    Model-->>API: One full question
  end
  API->>Model: Question
  Model-->>API: Vector
  API->>DB: The 5 closest passages of this owner and bot
  alt No passage is close enough
    API-->>Owner: "I don't know". The model is not asked
  else
    API->>Model: Question and passages
    Model-->>API: Answer and the passages it used, or "not found"
    API->>API: Check numbers and words against those passages
    API-->>Owner: Answer with source and page, or "I don't know"
  end
```

### The life of one chat reply with credits (planned, stages 3 and 4)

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
  document_versions ||--o{ passages : "split into"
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
  passages {
    uuid owner_id FK
    uuid bot_id FK
    uuid version_id FK
    int page
    text content
    vector embedding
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
- **Swappable parts.** The model, vector store, file storage, queue and payments sit behind small interfaces in `packages/shared/src/ports.ts`. The payment part has no implementation yet.
- **A fake model for tests.** It returns the passage that shares the most words with the question. It is not AI, and no quality number will ever be based on it.
- **A passage never crosses a page.** This makes the page number next to an answer always true.
- **Three chances to say "I don't know".** No close passage, the model says so, or the answer contains a number or words that are not in its sources. The last check is plain code. It cannot catch a wrong meaning, such as a missing "not".
- **A follow-up becomes a full question first.** The search and all checks then work on one question, and the dashboard shows what was searched.
- **Every route needs a separation test.** A test reads the real list of routes from Express and fails when a new one has no check.
- **No vector index.** Each bot has at most 20 documents, so PostgreSQL can compare every passage, and the result is exact.
- **Ollama has no internet access.** Anyone who can reach Ollama can make it download from any address. A separate container downloads the models and stops.
- **The widget loader is tiny.** An integrity hash works only for a file that never changes, so the parts that will change live in the iframe.
- **A small migration runner** instead of a library: about 60 lines that are easy to explain.

## Security summary

The threat model, with the status of each protection, is in [docs/security.md](docs/security.md). It is a self-review by the builder, not an independent audit.

The main limits today: an integrity hash does not protect the iframe's own files, Docker base images are pinned by version and not by digest, and the limits are per owner only.

## Cost

Everything here is free to run: GitHub Actions and Codespaces within the monthly free hours, Clerk in development mode, and open-source containers. No cloud resources are created. Running this for real customers would cost money, at least for hosting, an AI model, and a Clerk plan with two-factor login.
