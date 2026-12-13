# Portunus Rewards Platform

The web platform of the **PortunusCOIN × SentientNodes** project. It connects, in one dApp, the two smart contracts deployed on Ganache, the AI pipeline (Stable Diffusion Turbo) and the IPFS metadata.

## Start it

1. Start **Ganache** and open the **PortunusCOIN-SentientNodes** workspace (RPC `http://127.0.0.1:7545`).
2. Double-click **`scripts\start-platform.bat`** from the project root, or run:
   ```bash
   cd platform
   npm install      # first time only
   npm start
   ```
3. Open **http://127.0.0.1:3000**.

No wallet is needed: in *demo mode* the platform uses Ganache's unlocked accounts (switch accounts in the top-right menu). MetaMask is optional (see below).

## What each page does

| Page | Who | What it does on-chain / off-chain |
|---|---|---|
| **Dashboard** | everyone | Balance, total earned, badges, leaderboard rank; **daily faucet** with live countdown (`claimFaucet`); personal activity feed |
| **Mint a badge** | verified students | Pick an AI artwork → `approve(SentientNodes, 50 PTC)` → local oracle authorization → `mintWithSignature(...)` |
| **AI Studio** | everyone / oracle | Generates a new artwork with **SD-Turbo** from traits (class, colour, achievement, seed), computes the IPFS CIDs and the ERC-721 metadata; the **AI Oracle** evolves a badge (level +1) with `evolveNode` |
| **Gallery** | everyone | All minted badges with AI provenance (model, prompt, seed), IPFS URIs and on-chain history; unminted artworks |
| **Rewards** | everyone | PTC earned per student (faucet vs merit chart), leaderboard, merit-reward history with the on-chain reasons |
| **Admin** | University Admin | `rewardStudent` with a reason, mint price, faucet settings, AI oracle, treasury (recycling), student directory |
| **Explorer** | everyone | Latest blocks/transactions decoded with the contract ABIs (function, arguments, events, gas, status) |

## How it is linked to the project

```
browser (public/)  ──/rpc──▶  server.js  ──JSON-RPC──▶  Ganache 127.0.0.1:7545
                                                          ├─ PortunusCoin  0x526B…BB12
                                                          └─ SentientNodes 0x1A44…8141
browser  ──/ipfs/<cid>──▶  server.js  ──▶  ai-pipeline/output/** + platform/data/jobs/**  (fallback: ipfs.io)
browser  ──/api/ai/generate──▶  server.js  ──HTTP──▶  local FastAPI worker  ──▶  SD-Turbo (kept in memory)
```

* **Contracts**: addresses in [`config.json`](config.json), ABIs in [`abi/`](abi/) (exported from the compiled sources).
* **Transactions**: every action is first simulated with `eth_call`, so the contract's custom error (e.g. `FaucetCooldownActive`) is shown in plain English before anything is sent; then it is sent from the selected Ganache account (or MetaMask).
* **IPFS**: the server is a local gateway. It indexes the pipeline outputs by their **raw CIDv1** and serves `/ipfs/<cid>`, so the `tokenURI`s resolve locally. With a local Kubo node running, use `npm run ipfs:pin`; it pins the raw blocks and verifies that Kubo returns exactly the same CIDs stored in the contract.
* **AI**: a localhost FastAPI worker starts with the platform and loads SD-Turbo once. Generations run one at a time at 384×384, which fits the local 4 GB GPU and avoids reloading the model for every request. Results are written to `data/jobs/<id>/`.
* **Approval**: new badge artwork is linked to the requested student wallet. The university administrator approves it or records a rejection reason before the local oracle can issue a mint signature.
* **Names**: the people directory (names ↔ addresses) is kept by the platform in `config.json` and `data/people.json`; everything else is read from the chain.

## API (server.js)

| Method & path | Purpose |
|---|---|
| `POST /rpc` | JSON-RPC proxy to Ganache (single or batch) |
| `GET /ipfs/:cid` | Local IPFS gateway (falls back to the public gateway) |
| `GET /api/config` | Chain id, contract addresses, ABIs, AI pipeline vocabulary |
| `GET /api/health` | Ganache, AI pipeline and IPFS index status |
| `GET /api/people`, `POST /api/people` | Student directory |
| `GET /api/artworks` | All AI artworks (pipeline + studio) with their CIDs and metadata |
| `POST /api/ai/generate` | Start a generation job `{tokenId, name, nodeClass, coreColor, level, achievement, seed, purpose}` |
| `GET /api/ai/jobs`, `GET /api/ai/jobs/:id` | Job queue and results |
| `GET /api/admin/artwork-requests` | Authenticated approval queue with its decision status |
| `POST /api/admin/artwork-approvals`, `POST /api/admin/artwork-rejections` | Approve a request or reject it with a reason |

## MetaMask (optional)

Click **Connect MetaMask** in the account menu: the platform adds the Ganache network (chain id 1337, RPC `http://127.0.0.1:7545`). To act as one of the Ganache accounts, import its private key into MetaMask (key icon next to the account in Ganache). **Test keys only — never use them on a real network.**

## Configuration

Edit [`config.json`](config.json): port, Ganache RPC, contract addresses (after a redeployment), account names, AI worker URL and the public IPFS gateway. `kuboApi` is used only by `npm run ipfs:pin`.
