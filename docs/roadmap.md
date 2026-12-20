# Roadmap

Stage 0, the setup, is the current state. Nothing below exists yet.

## Stage 1: upload a PDF, ask, get an answer with its source

- Upload with checks on real file type, size and page count, under a random file name
- The worker reads the PDF in a container without internet access, splits it and stores vectors
- Ollama writes the answer. It shows the source and page, or says "I don't know"
- Only approved email addresses may use the AI, checked on the server

Done when: it answers 10 questions from one PDF.

## Stage 2: customer separation in every feature, and 50 test questions

- A test for every new table, file and route: one owner cannot reach another's data
- Clerk webhooks with signature checks, where a repeated message changes nothing
- 50 questions: 30 answerable, 10 not in the documents, 5 follow-ups and 5 bias pairs

Done when: real scores are printed on every code change, also when they are low.

## Stage 3: script tag, website verification, branding, visitor limits

- The owner proves control of a website with a one-time file or DNS record
- The chat iframe on its own origin, and short-lived visitor tokens
- Widget keys that can be replaced and cancelled, with each change in the audit log
- A switch to disable a bad widget version, and a written rollback test
- Limits per visitor, address and bot

Done when: the bot runs on a separate test website, and refuses an unverified one.

## Stage 4: credits, dashboard, payments

- Reserve, spend and refund credits, using the batch that expires first
- Dashboard: balance, expiry dates, usage, unanswered questions, thumbs-down replies
- Fake payments first, then Razorpay test mode
- The owner signs in again before buying credits or deleting data

Done when: a repeated payment message adds credits only once.

## Stage 5: load test, video and final README

- k6 load test with 50 to 100 visitors against the fake model, with the measured result
- Script for the demo video
- Docker base images pinned by digest
- Final README

## Possible later work

- **Amazon Bedrock adapter**, tested only with mocks and described that way.
- **S3 and SQS adapters, tested with LocalStack.** They would fit behind `FileStore` and `JobQueue`. Current LocalStack versions need an account and a token, so this would stay optional and outside the automatic checks.
