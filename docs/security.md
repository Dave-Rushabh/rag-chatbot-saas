# Threat model

This is a short self-review by the builder. It is not an independent audit, and it does not say that the project is secure.

**Status:** _Done_ means that the code exists and a test or check covers it. _Planned_ means that it does not exist. _Accepted_ means that the risk stays, for the reason given.

## Widget and script tag

| What could happen                                              | Protection                                                                                                                  | Stage | Status                                                                   |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------ |
| Someone changes the widget file that customers load            | The script tag has an integrity hash. The browser refuses a changed file                                                    | 0     | Done, tested in Chrome                                                   |
| A released version is replaced                                 | The build refuses to write different content for an existing version                                                        | 0     | Done in the build. The server that hosts releases is planned for stage 3 |
| The chat iframe's own files are changed                        | The hash does not cover them. They depend on our release process: review, protected main branch, two-factor login on GitHub | 3     | Planned                                                                  |
| The customer's page reads the chat, or the chat reads the page | Sandboxed iframe on a separate origin                                                                                       | 0     | Done in the loader, tested in Chrome                                     |
| Another script sends fake messages to the loader               | Checks on origin, source window and exact message shape                                                                     | 0     | Done, tested in Chrome                                                   |
| A bad widget version is released                               | A switch to disable a version, and the rollback steps below                                                                 | 3     | Planned                                                                  |
| A third-party CDN is hacked                                    | The script is served from our own origin                                                                                    | 3     | Planned                                                                  |
| An owner runs the bot on a website they do not control         | One-time file or DNS record. The app's database role cannot mark a website as verified                                      | 3     | Database rule done, check planned                                        |
| The website checker is used to reach internal addresses        | Block private addresses, also after redirects and DNS changes, and limit size and time                                      | 3     | Planned                                                                  |
| A copied public key is used outside a browser                  | The allowed-website check can be faked there, so limits and daily credit caps per visitor, address and bot are also needed  | 3, 4  | Planned                                                                  |
| The owner's login reaches the widget                           | The widget has no Clerk code, and its frame is on another origin                                                            | 0     | Done in the loader                                                       |

## Sign-in

| What could happen                                     | Protection                                                                                                             | Stage   | Status                                                           |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------- |
| The app runs without sign-in because keys are missing | Website and API refuse to start                                                                                        | 0       | Done, tested                                                     |
| A forged, expired or foreign token is used            | The API checks signature, issuer, expiry, origin and token version                                                     | 0       | Done, tested                                                     |
| Two-factor login is skipped                           | A pending session is refused, and the API requires that the second factor was used                                     | 0       | Done with test tokens. Real Clerk sign-in must be tested by hand |
| A mistake in the Next.js proxy opens a page           | The page and the API each check again                                                                                  | 0       | Done, tested                                                     |
| The test sign-in is switched on in production         | There is no switch, and the build does not contain the file                                                            | 0       | Done, tested                                                     |
| A stolen session is used for a sensitive action       | Deleting a document needs a second factor from the last 10 minutes. The same is planned for websites, keys and credits | 1, 3, 4 | Done for deleting, tested with test tokens                       |
| A stranger signs up and uses the AI                   | Only verified addresses on the approved list, checked by the API. A missing claim means no access                      | 1       | Done, tested                                                     |
| Another website sends a request in the owner's name   | The browser header `Sec-Fetch-Site` must say that the request came from our own page                                   | 1       | Done, tested                                                     |
| A token still works for a short time after sign-out   | Clerk tokens live for about one minute                                                                                 | 0       | Accepted: short time                                             |
| Fake or repeated Clerk webhooks                       | Signature check, and each message id is used once                                                                      | 2       | Planned                                                          |

## Customer data

| What could happen                                                                                       | Protection                                                                                                       | Stage | Status                                                             |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------ |
| One owner reads or changes another's rows                                                               | Row-level security on every customer table, with the owner taken only from the verified token                    | 0     | Done, tested                                                       |
| A row points to another owner's bot or document                                                         | Foreign keys include the owner                                                                                   | 0     | Done, tested                                                       |
| A new table is added without this protection                                                            | A test checks every table that has an `owner_id`                                                                 | 0     | Done                                                               |
| The app changes credits or history                                                                      | The app's database role has no permission for it                                                                 | 0     | Done, tested                                                       |
| Logs show personal data                                                                                 | Known secret fields are hidden. Questions, answers and document text are not logged                              | 0, 1  | Done, by review. Free text inside an error message is not filtered |
| SQL injection                                                                                           | Only queries with parameters                                                                                     | 0     | Done, by review                                                    |
| SQL injection inside the app bypasses row-level security, because the attacker could set `app.owner_id` | Row-level security stops forgotten filters, not injected SQL. Keep every query parameterised and review new ones | 0     | Accepted: remaining risk                                           |

## Documents and AI

| What could happen                                            | Protection                                                                                                                                                                          | Stage | Status                                                                                            |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------- |
| A harmful PDF attacks the parser                             | The worker has no internet access, no Linux capabilities, a read-only disk and 1 GB of memory. Reading runs in a thread with a time and memory limit and without the app's settings | 1     | Done. The thread is not a full sandbox: a flaw in the PDF library would give access to the worker |
| A hacked worker uses Ollama to reach the internet            | Ollama has no internet access. A separate container downloads the models                                                                                                            | 1     | Done                                                                                              |
| A hacked worker reads other owners' data                     | It has the app's database login and can read all files, so it could name any owner                                                                                                  | 1     | Accepted: remaining risk                                                                          |
| A file that is not a PDF, is too large or has too many pages | Checks on first bytes, 8 MB, 200 pages and 1 million characters. Files get a random name                                                                                            | 1     | Done, tested                                                                                      |
| A file that crashes the worker is tried for ever             | It is marked as failed after the second crash                                                                                                                                       | 1     | Done, tested                                                                                      |
| Hidden instructions in a PDF control the model               | The model gets no tools and no secrets. Document text is sent as data, and the answer is checked against its sources                                                                | 1, 2  | Done, and the sample handbook contains one. It can be reduced, not removed                        |
| The model invents an answer                                  | Three ways to end with "I don't know", and the source is always shown                                                                                                               | 1     | Done. Wrong answers are still possible                                                            |
| An AI reply or a bot name runs as code                       | Text is never turned into HTML. A lint rule blocks it, and pages have a strict content security policy                                                                              | 0     | Done for existing pages                                                                           |

## Credits and payments

| What could happen                            | Protection                                | Stage | Status                            |
| -------------------------------------------- | ----------------------------------------- | ----- | --------------------------------- |
| A repeated event adds or takes credits twice | A unique key for each event in the ledger | 0, 4  | Database rule done, logic planned |
| Two replies spend the same credit            | Lock the batch while reserving            | 4     | Planned                           |
| A fake payment message adds credits          | Signature check on the raw body           | 4     | Planned                           |

## Delivery

| What could happen                                       | Protection                                                                                    | Stage | Status                                                               |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----- | -------------------------------------------------------------------- |
| A hacked npm package runs during install                | Install scripts are off, versions are locked, signatures are checked, and updates wait 7 days | 0     | Done                                                                 |
| A hacked GitHub Action                                  | Actions are pinned to a commit. The workflow can only read code and has no secrets            | 0     | Done                                                                 |
| A Docker base image changes under the same tag          | Weekly update checks. Pin by digest later                                                     | 5     | Accepted until stage 5                                               |
| A secret is committed                                   | Secret scan of the whole history, and `.env` is ignored                                       | 0     | Done                                                                 |
| The codespace runs Docker inside a privileged container | It is a temporary machine for one person. Open only trusted branches in it                    | 0     | Accepted                                                             |
| One owner floods the API or the model                   | 10 questions a minute, 200 a day, 20 uploads an hour and 20 documents                         | 1     | Done, tested. Limits per address and visitor are planned for stage 3 |

## Rollback of a bad widget version (plan)

1. Disable the version on the server, so that its chat frame stops.
2. Release a fixed version with a new number. Never change the old file.
3. Send owners the new script tag, because the old hash matches only the old file.

Step 1 stops the chat, but the old loader file still runs on customers' pages until they change the tag. That is one more reason to keep the loader tiny.
