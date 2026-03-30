# Arweave AO Template Lite

Starter template for building permaweb apps with Arweave deploy tooling and AO reference docs.

## Included

- App scaffold: `index.html`, `styles.css`, `src/main.js`, `public/`
- Deployment scripts with code archive tagging and fork lineage support
- Docs suite: `PERMAWEB_SKILLS.md` and `AO-PROCESS-GUIDE.md`
- Policy helpers: AGENTS acknowledgement, source/deploy checks, and `ship` pipeline

## Quick Start

```bash
npm install
npm run agents:ack
npm run build
npm run preview
```

## Deploy

```bash
npm run deploy:up
```

Wallet resolution order:

1. `--wallet=/absolute/path/to/wallet.json`
2. `ARWEAVE_WALLET`
3. `wallet.json` in app root (auto-generated if missing)

Defaults:

- Gateway: `https://arweave.net`
- Fork lineage source: `data/fork-origin.json`

Deploy output includes:

- `App URL`
- `Code Archive URL`

## Release Workflow

```bash
npm run ship
```

`ship` installs dependencies if needed, generates `wallet.json` if missing, runs deploy, and validates required output links.
