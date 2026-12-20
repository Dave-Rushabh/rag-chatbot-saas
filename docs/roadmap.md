# Roadmap

Stages 0 to 3 are built. The stages below them do not exist yet.

## Done: stage 0, the setup

## Done: stage 1, upload a PDF, ask, get an answer with its source

The goal was 10 correct answers from one PDF. The measured result is in the README.

Left for later: scanned PDFs, replacing a document with a new version, and keyword search next to meaning search.

## Done: stage 2, customer separation in every feature, and 50 test questions

Every route has a test in which one owner tries to reach another owner's data. The real scores are in the README, also where they are low. They are printed when the code for answers changes, not on every change, because a run takes about half an hour without a graphics card.

## Done: stage 3, script tag, website verification, branding, visitor limits

Left for later: checking a verified website again after some months, and more than one bot per owner.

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
