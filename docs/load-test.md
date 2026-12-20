# Load test

## Result

Measured on GitHub Actions on 20 December 2026, on one small shared machine that also ran the test itself.

| Measure                            | Result                                   |
| ---------------------------------- | ---------------------------------------- |
| Visitors at the same time          | 50 for 2 minutes, then 100 for 2 minutes |
| Questions answered                 | 1,696                                    |
| Failed requests                    | 0                                        |
| Middle answer time                 | 1,028 ms                                 |
| 95 of 100 answers were faster than | 1,057 ms                                 |
| 99 of 100 answers were faster than | 1,099 ms                                 |
| Slowest answer                     | 1,191 ms                                 |
| Credits used                       | 1,696, exactly one per answer            |

**The model was a fake one that waits 1,000 ms.** So the project's own work took about 30 to 190 ms for each question: the widget server, the token check, four limits in Redis, a search through 2,000 passages, and the credit functions.

## What this does not show

- **Nothing about a real model.** With Ollama and no graphics card, one answer takes up to a minute, and only a few can run at once. The model is the limit, not this code.
- **Nothing about millions of replies.** 100 visitors who ask every 10 to 14 seconds make about 8 questions a second. Bigger numbers in the project plan are calculations, not results.
- **Only one owner.** Reserving a credit takes turns per owner, so one very busy owner is the hardest case for that step.

## Run it again

On GitHub: **Actions → Load test → Run workflow**. On your own machine, with Docker:

```sh
npm ci
npm run load
```

It starts the containers with the fake model and adds test data to the local database. The result also checks that the credits are exact. Afterwards, `docker compose down --volumes` removes the test data, **and all other local data of this project**.
