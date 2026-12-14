# Project 2 · ICO & NFT Automated Platform (`PortunusCoin`, `PortunusICO`, `SentientNodes`)

Automated Solidity smart-contract suite combining an **ERC-20 token (`PortunusCoin`)**, an **ICO crowdsale (`PortunusICO`)**, and an **AI-generated ERC-721 NFT collection (`SentientNodes`)**, with **73 passing Hardhat tests** and **GitHub Actions CI/CD** targeting **Polygon Amoy Testnet (`Chain ID 80002`)**.

## Structure

- `2-NFT POLYGON/` — Primary Hardhat workspace (`contracts/`, `test/`, `scripts/deploy-ico-amoy.js`, `hardhat.config.js`).
- `1-NFT/` — AI NFT art pipeline & project PDF reports (`reports/`).
- `2-NFT GANACHE/` — Local Ganache testing variant.
- `.github/workflows/ico-nft-ci.yml` — Automated compile, test (73/73), and optional Polygon Amoy deployment workflow.

## Quick Commands

```bash
cd "2-NFT POLYGON"
npm install
npx hardhat compile
npx hardhat test
```

## Polygon Amoy Deployment (Local)

Create a local `.env` (never commit it) with `AMOY_RPC_URL` and `PRIVATE_KEY`, then run:

```bash
npx hardhat run scripts/deploy-ico-amoy.js --network amoy
```
