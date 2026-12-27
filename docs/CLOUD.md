# Building in Claude Code on the web

## Start

1. In a terminal, run `claude` and type `/web-setup` once. This connects GitHub, so the cloud can open this private repo.
2. From this folder, run:

```bash
claude --cloud "Read AGENTS.md, PLAN.md, docs/ARCHITECTURE.md and docs/VIBED.md. Then do every open cloud task in docs/TASKS.md in order, from task 2 to task 26. One pull request per task: tests first, pass the merge check in AGENTS.md, squash-merge, continue. Everything runs on the fakes, so skip anything that needs a key, a login or real money and note it in the pull request. Stop after task 26, or if a rule in AGENTS.md would be broken, and list what is done, what is not and what you need from me."
```

You can also open https://claude.ai/code, pick this repo and paste the text in quotes.

## GitHub from inside a cloud session

- Start only after `/web-setup` says it worked. Without it, a session may start but be unable to push.
- `gh pr` and `gh issue` are blocked there. Use the built-in GitHub tools or `gh api`: `POST repos/{owner}/{repo}/pulls` opens a pull request, and `PUT repos/{owner}/{repo}/pulls/{number}/merge` with `merge_method=squash` merges it.
- Any branch can be pushed, but not deleted. Leave old branches for the owner.

## Environment settings

- **Network access:** the default list includes the npm registry, which is all tasks 2 to 26 need. Task 23 needs a browser for Playwright. If `npx playwright install chromium` is blocked, add `cdn.playwright.dev` and `playwright.download.prss.microsoft.com` to **Allowed domains**, or leave tasks 17 to 23's browser tests for the owner's computer and say so in the pull request.
- **Secrets:** none are needed. To let task 4's contract test also run against the real Vibed sandbox, add `VIBED_API_KEY` (a `vbd_test_` key only) and `VIBED_WEBHOOK_SECRET`, and add `vibed.cards` to **Allowed domains**. Never add a live key here.

## Packages

Use `npm ci`. The lockfile is `package-lock.json`. Keep other lockfiles out of the repo.

## What stays on the owner's computer

Everything in [OWNER.md](OWNER.md): the hackathon application, Vibed keys, the database, the deploy, the Telegram bots, the token, real trades and the submission. To bring a cloud session back to the terminal, use `claude --teleport`.
