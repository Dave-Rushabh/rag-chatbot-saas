# Roadmap

All five stages are built.

## Done: stage 0, the setup

## Done: stage 1, upload a PDF, ask, get an answer with its source

The goal was 10 correct answers from one PDF. The measured result is in the README.

Left for later: scanned PDFs, replacing a document with a new version, and keyword search next to meaning search.

## Done: stage 2, customer separation in every feature, and 50 test questions

Every route has a test in which one owner tries to reach another owner's data. The real scores are in the README, also where they are low. They are printed when the code for answers changes, not on every change, because a run takes about half an hour without a graphics card.

## Done: stage 3, script tag, website verification, branding, visitor limits

Left for later: checking a verified website again after some months, and more than one bot per owner.

## Done: stage 4, credits, dashboard, payments

The goal was that a repeated payment message adds credits only once. Tests cover it for both providers. Razorpay itself was not used, because it needs your own test keys.

Left for later: warnings by email, tax invoices and refunds of money.

## Done: stage 5, load test, video script, final README

The result is in [load-test.md](load-test.md), and the script for the video is in [demo-script.md](demo-script.md). Recording the video is still to do.

## Possible later work

- **A better model.** `gemma3:4b` already replaced `llama3.2:3b`. It says "no" too often when the documents say nothing. Compare a larger one.
- **Before real customers:** a paid Clerk plan, hosting, live payments with tax invoices, an independent security review, and backups.
- **Native speakers** should read the translated chat texts, and documents in Arabic need an embedding model for many languages.
- **Amazon Bedrock adapter**, tested only with mocks and described that way.
- **S3 and SQS adapters, tested with LocalStack.** They would fit behind `FileStore` and `JobQueue`. Current LocalStack versions need an account and a token, so this would stay optional and outside the automatic checks.
