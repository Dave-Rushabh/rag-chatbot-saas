# Script for the demo video

About 5 minutes. Say it in your own words. Use only the sample documents, and hide your email address and keys.

## Before you record

- [ ] Finish "Set up Clerk" in the README, and test the sign-in once
- [ ] Run `npm run up`, and wait until `docker compose ps` shows every container as healthy
- [ ] Upload both files from `samples/`, so that the recording does not wait for them
- [ ] Ask one question, so that the model is already loaded
- [ ] In a codespace, set port 3002 to public for the recording, and to private afterwards
- [ ] Cut the waiting time in the video, and say that you did

## The story

| Time | Show                                                          | Say                                                                                                                                    |
| ---- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00 | The demo shop with the chat                                   | "A shop adds one line to its website and gets a chatbot that answers only from its own documents."                                     |
| 0:20 | Sign-in with the authenticator code                           | "Owners need two-factor login. The API checks that the second factor was really used, and does not trust the dashboard."               |
| 0:50 | Upload a PDF                                                  | "A worker without internet access reads the file, because a PDF from a stranger can be dangerous."                                     |
| 1:15 | Ask: _How much is delivery inside Ahmedabad?_ Open the source | "The answer shows the document and page. A passage never crosses a page, so the number is always right."                               |
| 1:45 | Ask: _And to another city?_                                   | "A follow-up is first written as a full question. The dashboard shows what was searched."                                              |
| 2:05 | Ask: _Do you sell motorcycles?_                               | "It says I don't know. That costs the owner nothing, so the bot has no reason to guess."                                               |
| 2:25 | The script tag in the Website tab                             | "The tag has an integrity hash. If someone changes the file, the browser refuses it."                                                  |
| 2:50 | Open the demo shop with the key, and ask                      | "The chat runs in an iframe on another origin. The browser shows it only on websites that the owner has proved to control."            |
| 3:20 | Home, then Inbox. Answer an open question                     | "A credit is reserved before the model is called and comes back if it fails. The owner's answer is used next time."                    |
| 3:50 | `customer-separation.test.ts`                                 | "Every route has a test in which one customer tries to reach another. A new route without one fails."                                  |
| 4:15 | The score table in the README                                 | "These are the real scores, with the mistakes. The search found the right passage every time. The small model is still the weak part." |
| 4:40 | The load test result                                          | "100 visitors with a fake model, and the credits were exact. It says nothing about a real model at that size."                         |

## Questions you should be ready for

- Why row-level security, and what does it not protect against?
- Why does the API check the token again, when the dashboard already did?
- What happens if the server stops between reserving and spending a credit?
- What does an integrity hash not cover?
- How would you make the answers better? (The search was not the problem. A slightly larger model helped, and the README compares both.)
- What would you change before real customers use it?

## Be honest about

- The payments are simulated, or in test mode
- It is not deployed and has no customers
- The security review was done by the builder, not by an independent person
- AI helped to write the code. Explain the parts you understand, and say so when you do not know something
