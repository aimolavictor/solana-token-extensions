# Testing

The examples in this skill run in-process, with no network and no faucet, and they pass deterministically. A reviewer can clone the repo and watch them go green in seconds. That is the bar this skill holds generated code to: you do not trust a Token-2022 flow until a test reads the state back and asserts it.

## Why in-process

Public devnet faucets rate-limit hard (HTTP 429), so airdrop-based tests are flaky and slow. An in-process Solana VM removes the network entirely: instant funding, deterministic results, runnable in CI.

Two options:
- **solana-bankrun** speaks web3.js v1 (`PublicKey`, `Keypair`, `Transaction`). It pairs directly with `@solana/spl-token` 0.4 instruction builders, so the examples use it.
- **litesvm** speaks `@solana/kit` (web3.js v2). Use it for kit codebases. Its JS binding takes base58 address strings and kit transactions, so it does not mix with web3.js v1 objects.

Both bundle the Token-2022 program, so there are no `.so` files to load.

## Run them

```bash
cd examples
npm install
npm test                          # runs all bankrun suites
npx tsx 04-combined.bankrun.ts    # or one at a time
```

For a real on-chain demo (needs a funded devnet wallet): `npx tsx 01-transfer-fee-token.ts`.

## The pattern

```ts
import { start } from 'solana-bankrun';

const ctx = await start([], []);
const client = ctx.banksClient;
const payer = ctx.payer;          // pre-funded, no faucet

// build a v1 Transaction with the spl-token instruction builders, then:
tx.recentBlockhash = (await client.getLatestBlockhash())[0];
tx.feePayer = payer.publicKey;
tx.sign(payer, mintKeypair);
await client.processTransaction(tx);
```

Reading state back: `client.getAccount(addr)` returns raw bytes. Wrap them and unpack offline, no RPC:

```ts
const raw = await client.getAccount(addr);
const owner = raw.owner instanceof PublicKey ? raw.owner : new PublicKey(raw.owner);
const info = { data: Buffer.from(raw.data), owner, lamports: Number(raw.lamports), executable: raw.executable, rentEpoch: 0 };
const acc = unpackAccount(addr, info, TOKEN_2022_PROGRAM_ID);
```

Then assert. Write the assertion before you trust the code. If a test fails twice on the same issue, stop and read the program error, do not guess.

## What's covered

| Example | Proves |
|---|---|
| `02-transfer-fee.bankrun.ts` | fee withheld on transfer, amount math correct |
| `03-metadata.bankrun.ts` | on-chain name/symbol/uri stored in the mint, sizing correct |
| `04-combined.bankrun.ts` | fee + metadata coexist on one mint |
| `05-withdraw-fees.bankrun.ts` | harvest withheld fees to mint, withdraw to a collector |
