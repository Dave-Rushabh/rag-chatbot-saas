# Plugsy

**Plug in. Your website talks back.** A chatbot as a service that answers from your own documents (RAG).

A website owner signs in, uploads documents, and adds a chatbot to their website with one script tag. The bot answers only from those documents, shows the source and page, and says "I don't know" when it is not sure. The owner pays with credits. Website visitors never pay and need no account.

This is a portfolio project. It uses free tools only, is not deployed anywhere and has no customers. The code was written with the help of AI.

## What works today, and what does not

**Works today**

- Sign-in with two-factor login (Clerk), and an approved-email list for everything that uses AI
- A dashboard with five tabs for phone and laptop: Home, Files, Ask, Inbox and Website
- PDF files that the owner uploads, checks and deletes
- Answers from a small open model on the same machine (Ollama), with the source and page
- "I don't know" when the documents do not contain the answer
- Follow-up questions such as "And on Sunday?"
- Deleting a Clerk account also deletes that owner's data here
- A worker that reads PDFs without internet access
- A database where PostgreSQL itself keeps each owner's rows separate
- A chat window for other websites, added with one script tag. It has the owner's name, logo, color, first message and tone
- Website verification: the chat runs only on websites that the owner has proved to control
- Widget keys that can be replaced and cancelled, limits for visitors, and a demo shop to try it
- Eight more languages for the chat, which the owner switches on: Arabic (right to left), Spanish, French, German, Italian, Portuguese, Hindi and Russian
- Credits: 100 free ones, one per answer, returned for "I don't know" and for failures. The dashboard shows what is left, expiry dates, use and an estimate
- Payments: simulated by default. Razorpay is built for **test mode only**, and was tested with a stand-in, never with the real Razorpay service
- An inbox: open questions, answers that did not help, messages from visitors, and websites that copied the script tag. The owner can write the right answer, and the bot uses it next time
- Docker images, GitHub Codespaces and automatic checks on every pull request

**Not built yet**

- Emails. Warnings about credits are shown in the dashboard only
- Tax invoices and refunds of money
- Documents in other languages. The files should be in English, because the search works best in English
- Scanned PDFs, more than one bot per owner, and a new version of an existing document (delete it and upload again)

What was built in which order, and what could come next, is in [docs/roadmap.md](docs/roadmap.md).

**What has really been tested:** see [How good are the answers?](#how-good-are-the-answers), the [load test](docs/load-test.md) and the checks on the latest pull request. Clerk sign-in with a real account has to be tested by hand, with the checklist in [Set up Clerk](#set-up-clerk).

## Run it in GitHub Codespaces

You need no software on your laptop. Choose the 4-core machine: the AI model needs its 16 GB of memory.

1. Do the steps in [Set up Clerk](#set-up-clerk) first. Without the keys, the website and API refuse to start.
2. On GitHub, choose **Code → Codespaces → Create codespace**. The first start takes a few minutes.
3. In a codespace, Docker keeps its images in a disk file on the larger `/tmp` disk and the data in `/workspaces/.plugsy-data`, because the main disk is too small. If `/tmp` is emptied when the codespace stops, the next start downloads the images again.
   Then run `npm run up`. It builds and starts everything. The first start also downloads two models, about 3.6 GB.
4. Open the **Ports** tab and open port 3000. Keep the port private.
5. Under **Files**, upload `samples/blue-lantern-handbook.pdf`. Then open **Ask** and try: _How much is delivery inside Ahmedabad?_

| Command             | What it does                      |
| ------------------- | --------------------------------- |
| `npm run up`        | Build and start all containers    |
| `npm run logs`      | Show what the containers print    |
| `npm run down`      | Stop them and keep the data       |
| `npm run check`     | Formatting, lint, types and tests |
| `docker compose ps` | Show which containers are healthy |

An answer can take a minute or more, because the machine has no graphics card. To try the screens without the download, set `MODEL_PROVIDER=fake` and `COMPOSE_PROFILES=` in `.env` before step 3. Those answers come from a word search, not from AI.

Stop the codespace when you finish, because it uses your free hours while it runs.

### Try the widget on the demo shop

The demo shop is an invented customer website on port 3003. The widget runs on port 3002.

1. In the dashboard, open **Website**. Under **Prove it is yours**, add the demo shop: `http://localhost:3003`, or in a codespace the address of port 3003 from the **Ports** tab. Choose **Check now**. This one address needs no proof.
2. Under **Plug it in**, create a key and choose **Open the demo shop with this key**.

In a codespace, the script on port 3002 cannot load while that port is private, because the demo shop is another website and has no GitHub login for it. Set port 3002 to **Public** for the test and back to **Private** afterwards. While it is public, anyone with the address and a key can ask the bot questions, up to the daily limit.

### Run the tests

The tests use a real PostgreSQL and Redis, and create a new database for each test file.

```sh
npm run db:up
set -a; . ./.env; set +a
export TEST_DATABASE_URL="postgres://postgres:$POSTGRES_PASSWORD@127.0.0.1:5432/postgres"
export TEST_REDIS_URL="redis://:$REDIS_PASSWORD@127.0.0.1:6379"
npm run check
```

`npm run test:browser` runs the whole way from a customer's page to an answer. It needs Google Chrome, which GitHub Actions has and the codespace does not.

### How good are the answers?

`npm run eval` uploads the two sample documents, asks a real model 95 questions and prints every answer. GitHub runs it when the code for answers changes. The questions are 30 with an answer in the documents, 10 without one, 5 follow-ups, 5 pairs that ask the same thing about two different people, and 5 questions in each of 8 other languages. One document contains a hidden instruction that tries to change the answers.

Measured on GitHub on 20 December 2026 with `nomic-embed-text`, on a machine without a graphics card. `gemma3:4b` is the default now. `llama3.2:3b` was the default before:

| Measure                                                             | `gemma3:4b`  | `llama3.2:3b` |
| ------------------------------------------------------------------- | ------------ | ------------- |
| Correct answers, new questions                                      | 19 of 20     | 17 of 20      |
| Correct answers, the 10 questions used to improve the prompt        | 10 of 10     | 10 of 10      |
| "I don't know" when it should, new questions                        | 4 of 6       | 4 of 6        |
| "I don't know" when it should, the 4 questions used for the prompt  | 2 of 4       | 4 of 4        |
| Follow-up questions                                                 | 4 of 5       | 4 of 5        |
| Pairs about two people, both answers right                          | 5 of 5       | 4 of 5        |
| Other languages, the 32 questions with an answer                    | 32 of 32     | 26 of 32      |
| Other languages, the 8 questions without an answer                  | 1 of 8       | 8 of 8        |
| The right passage was among the search results                      | 77 of 77     | 77 of 77      |
| Text of another owner was found, or the hidden instruction followed | 0 times      | 0 times       |
| Time per answer                                                     | at most 62 s | at most 88 s  |

A third model, `qwen3:4b`, translated well but never gave an answer in the form that the code needs, so it was not used.

What goes wrong with `gemma3:4b`:

- **It says "no" instead of "I don't know".** Asked about motorcycles, it says that the shop does not sell them. The documents do not say so. This is the main weakness, and it explains 8 of the 13 misses above.
- **Wrong facts:** it said that an unused bicycle without its box can be returned (it cannot), and it gave the rental price as the price of the cheapest bicycle.
- **One miss is only the scoring:** "You get the 2,000 rupees deposit back if there is no damage" is right, but does not contain the expected word.
- **One of the 32 right answers was shown in English.** It was for an Arabic question, because the translation did not pass the checks.
- **Some translations sound unnatural.** The Arabic answer about the minimum age uses a wrong word for "riders". The number is right. No native speaker has checked the answers or the questions.

These are short documents in simple English. Real documents would be harder.

To run it yourself, start the databases as above, then:

```sh
docker compose -f compose.yaml -f compose.dev.yaml up --detach ollama
OLLAMA_URL=http://127.0.0.1:11434 npm run eval
```

### How many visitors can it handle?

100 visitors chatted at the same time on one small machine: 1,696 answers, no failures, and exactly 1,696 credits used. The model was a fake one that waits one second, so this measures the project's own code and not the AI. The details and limits are in [docs/load-test.md](docs/load-test.md).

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

### Razorpay test mode (optional)

Payments are simulated unless you switch this on. The code refuses live keys.

1. In the Razorpay dashboard, switch to **Test mode** and create an API key.
2. Add a webhook for the event `payment_link.paid` with your website address and `/api/webhooks/razorpay`. Choose a long random secret. Razorpay must be able to reach the website, so the port must be public during the test.
3. Add `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` and `PAYMENT_PROVIDER=razorpay` as Codespaces secrets, and restart the codespace.

### Checklist: test sign-in by hand

- [ ] Open the website. The public page shows without sign-in.
- [ ] Open the dashboard while signed out. You are sent to the sign-in page.
- [ ] Create an account. Clerk asks you to set up an authenticator app.
- [ ] Before you finish that step, open `/dashboard` in the address bar. It must not open.
- [ ] Finish the setup. The dashboard shows the upload form. If it says that you are not on the approved list, check the claims in step 5 and `APPROVED_EMAILS`.
- [ ] Sign out and sign in again. Clerk asks for a code.
- [ ] Upload the sample PDF and ask a question.
- [ ] Buy a plan with a test payment. The credits go up once.
- [ ] Ask something in the demo shop that is not in the documents. The question appears in the inbox.
- [ ] Wait more than 10 minutes, then delete the document. Clerk asks for your code again.
- [ ] If the dashboard says "Two-factor login is needed" right after the setup, sign out and in once. The API only accepts a session in which the second factor was used.

## How it is built

```mermaid
flowchart LR
  owner([Website owner]) --> web
  visitor([Website visitor]) --> widget
  subgraph docker[Docker Compose]
    web[web<br/>Next.js dashboard]
    api[api<br/>Express]
    widget[widget<br/>script and chat window]
    worker[worker<br/>no internet access]
    pg[(PostgreSQL<br/>with pgvector)]
    redis[(Redis<br/>queue and limits)]
    files[(File volume)]
    ollama[Ollama<br/>no internet access]
  end
  clerk[Clerk<br/>owner sign-in]
  web --> api
  web --> clerk
  api -->|public keys| clerk
  api --> pg
  api --> redis
  worker --> redis
  worker --> pg
  widget --> api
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
| `apps/widget`     | The script for customers' websites, the chat window, and the demo shop           |
| `packages/shared` | Database access, migrations, models, settings, logging and the swappable "ports" |
| `evals`           | The sample documents, their questions, and the real-model test                   |
| `load`            | The load test                                                                    |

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
  API->>API: Check signature, kind, issuer, expiry, origin, status and second factor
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

### The life of one chat reply with credits

```mermaid
sequenceDiagram
  actor Visitor
  participant Frame as Chat iframe
  participant API
  participant DB as PostgreSQL
  participant Model
  Visitor->>Frame: Asks a question
  Frame->>API: Question with a short-lived token
  API->>API: Check token, website and limits
  API->>DB: Reserve 1 credit, from the batch that expires first
  alt No credits left
    API-->>Frame: No credits
    Frame-->>Visitor: Contact form
  else Credit reserved
    API->>DB: Find passages of this bot, and answers the owner wrote
    API->>Model: Question and passages
    alt Answer that matches its sources
      API->>DB: Mark the credit as spent
      API-->>Frame: Answer with source and page
    else I don't know, or the call failed
      API->>DB: Give the credit back
      API-->>Frame: "I don't know", or a short error
    end
  end
  Note over API,DB: If the API stops in between, the credit comes back after 10 minutes
```

### Buying credits

```mermaid
sequenceDiagram
  actor Owner
  participant API
  participant DB as PostgreSQL
  participant Pay as Razorpay (test) or the simulation
  Owner->>API: Buy a plan (needs a recent second factor)
  API->>DB: New payment. The price comes from the plans table
  API->>Pay: Create a payment page
  API-->>Owner: Address of the page
  Owner->>Pay: Pays on the provider's own page
  Pay->>API: Signed message
  API->>API: Check the signature on the exact bytes
  API->>DB: confirm_payment
  DB->>DB: Known message? Known order? Already paid? Right amount?
  DB->>DB: Add the credits once, with a line in the history
```

### The widget on a customer's website

```mermaid
sequenceDiagram
  participant Page as Customer's page
  participant Browser
  participant Widget as Widget server
  participant API
  Page->>Browser: Script tag with integrity hash
  Browser->>Widget: Get /widget/1.0.0/loader.js
  Widget-->>Browser: File
  alt The file differs from the hash
    Browser--xPage: Blocked, nothing runs
  else The hash matches
    Browser->>Page: Run the loader, which adds a sandboxed iframe
    Browser->>Widget: Get the chat window for this key
    Widget->>API: Which websites are verified for this key?
    API-->>Widget: List
    Note over Widget: Another website gets nothing, and the owner sees it in the inbox
    Widget-->>Browser: Chat window, with the list as "frame-ancestors"
    Note over Browser: Shows the chat only if every page around it is in the list
    Browser->>Widget: Start a session (key and website)
    Widget->>API: Key, website and address of the visitor
    API->>API: Check limits, key and website
    API-->>Browser: Token for this bot, website and network, 15 minutes
    Browser->>API: Question with the token, through the widget server
    API->>API: Check the token, key, website, network and limits again
    API-->>Browser: Answer, document name and page
  end
```

### Proving control of a website

```mermaid
sequenceDiagram
  actor Owner
  participant API
  participant Site as Owner's website or DNS
  Owner->>API: Add https://shop.example.com (needs a recent second factor)
  API-->>Owner: A random value, different for each owner
  Owner->>Site: Publish it as a file or a DNS record
  Owner->>API: Check now
  API->>API: Refuse if any address of the name is private
  API->>Site: Read the DNS record and the file. No redirects, 1 kB, 5 seconds
  API-->>Owner: Verified, or not found
```

### Main tables

```mermaid
erDiagram
  owners ||--o{ bots : has
  owners ||--o{ credit_batches : has
  owners ||--o{ audit_log : has
  bots ||--o{ allowed_sites : "may run on"
  bots ||--o{ widget_keys : "opened with"
  bots ||--o{ documents : "answers from"
  documents ||--|{ document_versions : has
  document_versions ||--o{ passages : "split into"
  credit_batches ||--o{ credit_ledger : "changes of"
  owners ||--o{ payments : makes
  bots ||--o{ replies : gave
  bots ||--o{ owner_answers : "also uses"
  bots ||--o{ contact_messages : received
  bots ||--o{ blocked_sites : "was copied to"
  owners {
    uuid id PK
    text clerk_user_id UK
  }
  blocked_sites {
    uuid owner_id FK
    uuid bot_id FK
    text origin
    int tries
    timestamptz last_seen
  }
  bots {
    uuid id PK
    uuid owner_id FK
    text name
    text color
    text tone
    int daily_replies
  }
  allowed_sites {
    uuid owner_id FK
    uuid bot_id FK
    text origin
    text status
    text verification_token
  }
  widget_keys {
    uuid owner_id FK
    uuid bot_id FK
    text public_key UK
    timestamptz revoked_at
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
  payments {
    uuid owner_id FK
    text order_id UK
    int price_paise
    timestamptz paid_at
  }
  replies {
    uuid owner_id FK
    uuid session_id
    text question
    text answer
    boolean helpful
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
- **The app cannot write credits.** It can only call database functions that each do one complete step, such as "reserve one credit". The API cannot change a balance in any other way, and tests check that the balance equals the sum of the history.
- **Reserve first, settle later.** The credit is taken before the slow model call, so ten questions at once cannot use three credits ten times. No database connection is held while the model works.
- **"I don't know" is free.** The bot then has no reason to guess.
- **Payment happens on the provider's page.** No payment script runs on the dashboard, and no card number reaches this project.
- **Swappable parts.** The model, vector store, file storage, queue and payments sit behind small interfaces in `packages/shared/src/ports.ts`. Payments have two versions, in `apps/api/src/payments.ts`.
- **A fake model for tests.** It returns the passage that shares the most words with the question. It is not AI, and no quality number will ever be based on it.
- **A passage never crosses a page.** This makes the page number next to an answer always true.
- **Three chances to say "I don't know".** No close passage, the model says so, or the answer contains a number or words that are not in its sources. The last check is plain code. It cannot catch a wrong meaning, such as a missing "not".
- **A follow-up becomes a full question first.** The search and all checks then work on one question, and the dashboard shows what was searched.
- **Other languages are translated at the two ends only.** The question becomes English, and the checked answer becomes the visitor's language. So the search and all checks are the same for everyone, and the owner reads every question in English.
- **A translation must keep the facts.** Plain code compares numbers, addresses, days and months. When something differs, the visitor gets the English answer. In a test, a small model had translated "closed every Monday" as "closed every Sunday".
- **Every route needs a separation test.** A test reads the real list of routes from Express and fails when a new one has no check.
- **No vector index.** Each bot has at most 20 documents, so PostgreSQL can compare every passage, and the result is exact.
- **Ollama has no internet access.** Anyone who can reach Ollama can make it download from any address. A separate container downloads the models and stops.
- **The widget loader is tiny and never changes.** An integrity hash works only for a fixed file, so everything that will change lives in the iframe. Released files are committed to Git, and a check refuses any change to them.
- **The website list is checked twice.** The server does not send the chat window to another website. It also sends a `frame-ancestors` rule, so the browser refuses when any page around the chat is not on the list. A copied script tag shows nothing, also inside an iframe.
- **The tone is a choice from a list.** Free text would let an owner write new rules for the model.
- **One small database function for visitors.** A visitor has no owner yet, and row-level security hides every key. `find_widget` turns one exact, active key into two ids and shows nothing else.
- **A small migration runner** instead of a library: about 60 lines that are easy to explain.

- **The dashboard shows one tab at a time.** Each tab loads its data when it opens, so it is always fresh. The tab is part of the address, so links and the back button work.
- **Fonts come from our own server.** No visitor's address goes to a font service, and the security policy stays strict.

## Security summary

The threat model, with the status of each protection, is in [docs/security.md](docs/security.md). It is a self-review by the builder, not an independent audit.

The main limits today: the website check can be faked outside a browser, so only the limits protect a copied key. An integrity hash does not protect the iframe's own files. A small model can still give a wrong answer that sounds right.

## Cost

Everything here is free to run: GitHub Actions and Codespaces within the monthly free hours, Clerk in development mode, and open-source containers. No cloud resources are created. Running this for real customers would cost money, at least for hosting, an AI model, and a Clerk plan with two-factor login.
