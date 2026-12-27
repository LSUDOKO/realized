<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# Rules for coding agents

Realized is a Solana trading app where profit counts only once it is spent on a virtual card. It is built on Vibed's Terminal API and Cards API for the Vibed Hackathon.

Read [PLAN.md](PLAN.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) first, then take the first open task in [docs/TASKS.md](docs/TASKS.md).

| Read | When |
|---|---|
| [docs/VIBED.md](docs/VIBED.md) | Before any code that calls or fakes Vibed |
| [docs/BACKGROUND.md](docs/BACKGROUND.md) | Writing copy, the README or the judges' page |
| [docs/DESIGN.md](docs/DESIGN.md) | Before any page or component |
| [docs/CLOUD.md](docs/CLOUD.md) | Running in Claude Code on the web |
| [docs/OWNER.md](docs/OWNER.md) | A task needs a key, a login or real money |
| [docs/IDEAS.md](docs/IDEAS.md) | Only after task 26 |

## Rules that must not be broken

1. **Code decides every number.** Profit, spend and rank come only from the rules in "The number" in the architecture. Change that section before changing the code.
2. **Realized never holds user keys or user funds.** The wallet signs every trade and every transfer.
3. **Card details stay out of storage and logs:** card number, CVV, expiry, `details_url`, `wallet_link` and 3-D Secure codes. Show them to the card's owner and drop them.
4. **Secrets stay in the environment.** Use the names in `.env.example`. `.env` files are never committed. The Vibed bearer key is used on the server only.
5. **Every webhook is verified, then stored once, then applied.**
6. **Real results only.** Write a number, quote, user count or test result only when it happened. Use `[brackets]` for facts we don't have yet.
7. **The card is called a "virtual card"** in every user-facing string.
8. **Product copy states what the app does.** It gives no investment advice and promises no profit.
9. **Commit dates stay as they are**, and `main` is never rewritten.
10. Keep the owner's other hackathons and projects out of this repo.

## How to work

- One task, one branch, one pull request. Squash-merge when the check below passes, then start the next task. A cloud session can't delete branches, so leave them.
- Follow `.claude/skills/poteto-mode/SKILL.md`. It is hidden from the Skill tool, so read the file, then the matching file in its `playbooks/` folder.
- Write the failing test first for everything in `src/domain/` and `src/server/`.
- Outside systems are reached only through a port in `src/ports/`. Tests use the fakes.
- Use the simplest thing that works: the platform, then what is installed. Ask in the pull request before adding a dependency.
- Before using a library's API, read its installed version's docs or types.
- Put a comment only where the reason isn't obvious from the code.
- Fix the cause of a flaky test. Longer waits and retries are not fixes.
- If a task needs a key, a login or real money, skip that part, note it in the pull request and take the next cloud task.

## The check before every merge

`npm run check` runs lint, types, tests and the production build. It must pass before every pull request.

GitHub Actions may not start on this private repo. The job then fails after a few seconds with the note "The job was not started because recent account payments have failed".

- **If CI ran:** it must be green.
- **If it shows that billing note:** check a fresh copy and paste the output in the pull request. Merge only if it passes.

```bash
rm -rf /tmp/realized-check && git clone -q --branch "$(git branch --show-current)" . /tmp/realized-check
cd /tmp/realized-check && npm ci && npm run check
```

Any other failure is real. Fix it. Judge review-bot comments on their merits.

## Pull requests and commits

Title: `feat: attribute card purchases to loads`. Body: **Why**, **What changed**, **How it was checked** with real output, and **Known limits**. Add screenshots for page changes.

Commit messages and pull request bodies end with your own last line of content. Add no `Co-Authored-By` trailer and no "Generated with" footer.

## Done means

- The task's check in `docs/TASKS.md` passes and its output is in the pull request
- `npm run check` passes on a fresh copy
- The task is ticked, and any document that is now wrong is fixed

## Saving tokens

- Search with `rg` and read only the lines you need.
- Past 50 source files, use Graphify: `uv tool install graphifyy`, then `graphify extract . --code-only`, `graphify query "…"` and `graphify update .`. `graphify-out/` stays uncommitted.

## Writing

Short, plain sentences. Say what happened, including what failed. Leave out "AI-powered", "seamless" and "revolutionary".
