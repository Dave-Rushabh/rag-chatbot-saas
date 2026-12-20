# Roadmap

Stages 0 and 1 are built. Nothing below them exists yet.

## Done: stage 0, the setup

## Done: stage 1, upload a PDF, ask, get an answer with its source

The goal was 10 correct answers from one PDF. The measured result is in the README.

Left for later: scanned PDFs, replacing a document with a new version, and keyword search next to meaning search.

## Stage 2: customer separation in every feature, and 50 test questions

- A test for every new table, file and route: one owner cannot reach another's data
- Delete an owner's data when they delete their Clerk account, through Clerk webhooks with signature checks, where a repeated message changes nothing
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
- The owner verifies again before buying credits

Done when: a repeated payment message adds credits only once.

## Stage 5: load test, video and final README

- k6 load test with 50 to 100 visitors against the fake model, with the measured result
- Script for the demo video
- Docker base images pinned by digest
- Final README

## Possible later work

- **Amazon Bedrock adapter**, tested only with mocks and described that way.
- **S3 and SQS adapters, tested with LocalStack.** They would fit behind `FileStore` and `JobQueue`. Current LocalStack versions need an account and a token, so this would stay optional and outside the automatic checks.
