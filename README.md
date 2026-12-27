# Realized

Paper gains don't count. Realized is a Solana trading app where profit counts only once it is spent.

A trader sells part of a winning position, the USDC is loaded onto a virtual card, and each card purchase becomes a receipt that names the trade that paid for it. The leaderboard ranks traders by profit they actually spent.

Built for the [Vibed Hackathon](https://vibed.cards/hackathon) on Vibed's Terminal API and Cards API.

**Status:** planned and scaffolded. Nothing is live yet. The task list is in [docs/TASKS.md](docs/TASKS.md).

## Run it

```bash
npm ci
npm run dev      # http://localhost:3000
npm run check    # lint, types, tests, production build
```

## Read next

- [PLAN.md](PLAN.md): the idea, the scope and the risks
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how it is built and how the number is computed
- [docs/VIBED.md](docs/VIBED.md): notes on the Vibed APIs
- [docs/CLOUD.md](docs/CLOUD.md): building it in Claude Code on the web
- [docs/OWNER.md](docs/OWNER.md): the steps that need keys, logins or real money
- [AGENTS.md](AGENTS.md): rules for coding agents

The skills in `.claude/skills/` are copies of other people's work. Their licences are in `.claude/licenses/`.
