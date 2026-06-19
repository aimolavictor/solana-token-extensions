---
name: solana-token-extensions
description: Token-2022 (Token Extensions) on Solana. Create and manage mints with transfer fees, on-chain metadata, transfer hooks, interest, confidential transfers, non-transferable (soulbound), default account state, and permanent delegate. Covers the gotchas that break most integrations: program-id routing, account sizing for variable-length extensions, extension ordering, immutability, and reading extension state. For core program/frontend/testing patterns, delegates to solana-dev-skill.
user-invocable: true
---

# Solana Token Extensions (Token-2022)

Everything you do here uses the **Token-2022 program**, not the legacy Token program. They are two different program IDs and they are not interchangeable on a given mint.

- Token-2022: `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`
- Legacy Token: `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`

Every example in this skill is backed by a runnable, passing test in [`examples/`](../examples). When you generate code, you mirror those tested patterns. You do not invent API shapes.

## When to use Token-2022 vs legacy Token

Use **Token-2022** when the token needs any of: transfer fees, on-chain metadata without Metaplex, transfer hooks, interest-bearing balances, confidential balances, non-transferable (soulbound) tokens, a forced default-frozen state, or a permanent delegate.

Use **legacy Token** when the token is plain and needs the widest compatibility. Some older wallets, AMMs, and tooling still do not fully support Token-2022, and some extensions (notably transfer hooks and confidential transfers) are not supported everywhere. Always check the venue (DEX, CEX, wallet) before shipping a token with exotic extensions.

Decide once at creation. You cannot migrate a mint between the two programs.

## The extensions, grouped

Mint extensions (set on the mint, affect all holders):
- **TransferFeeConfig** - a basis-point fee withheld on every transfer, collected by an authority. See [recipes.md](recipes.md) and [`examples/01`, `examples/02`].
- **MetadataPointer + TokenMetadata** - name, symbol, URI, and custom fields stored in the mint itself, no Metaplex needed. See [recipes.md](recipes.md) and [`examples/03`].
- **InterestBearingConfig** - a displayed interest rate that scales the UI amount over time (cosmetic, not new tokens).
- **TransferHook** - call a custom program on every transfer (allowlists, royalties, KYC gates).
- **NonTransferable** - soulbound tokens that cannot move after mint.
- **DefaultAccountState** - new token accounts start frozen until an authority thaws them (gated distribution).
- **PermanentDelegate** - an authority that can transfer or burn from any account of this mint (use with extreme care, it is a centralization risk).
- **MintCloseAuthority** - lets the mint be closed and its rent reclaimed.
- **ConfidentialTransfer** - hidden balances and amounts via ZK proofs (limited venue support).

Account extensions (set on a token account):
- **ImmutableOwner** - owner can never change (ATAs get this automatically on Token-2022).
- **MemoTransfer** - require a memo on incoming transfers.
- **CpiGuard** - block certain actions via CPI for safety.

Full reference with mutability and venue notes: [extensions-reference.md](extensions-reference.md).

## Default stack (June 2026)

- `@solana/web3.js` 1.98.x for the classic API, or `@solana/kit` (web3.js v2) for new builds.
- `@solana/spl-token` 0.4.x for instruction builders and offline unpackers.
- `@solana/spl-token-metadata` 0.1.x for the TokenMetadata interface (`pack`, `unpack`, `createInitializeInstruction`).
- Testing: `solana-bankrun` (web3.js v1) or `litesvm` (web3.js v2) for in-process, no-network tests. See [testing.md](testing.md).

## Operating procedure

1. **Confirm the program.** Every instruction, every `getAssociatedTokenAddressSync`, every `getOrCreateAssociatedTokenAccount`, every unpacker takes `TOKEN_2022_PROGRAM_ID`. Forgetting it on even one call is the single most common bug. It silently resolves the wrong ATA or fails to parse.
2. **Pick the extensions** and confirm the target venues support them (see the venue notes in [extensions-reference.md](extensions-reference.md)).
3. **Size the account correctly.** Fixed-length extensions go in `getMintLen([...])`. Variable-length extensions (TokenMetadata) are paid for in rent but appended later by their init instruction via realloc. Getting this wrong gives "account too small" or overpaid rent. The exact pattern is in [recipes.md](recipes.md), proven in `examples/03`.
4. **Order the instructions.** In the create transaction: `createAccount`, then every `Initialize*` extension instruction, then `createInitializeMintInstruction`, and only then variable-length inits like the metadata `createInitializeInstruction`. Extension inits must come before InitializeMint.
5. **Build, then verify by reading back.** After creating, unpack the mint or account offline and assert the extension state is what you intended. Never assume; read it.
6. **Test in-process.** Use bankrun or litesvm so the test needs no faucet and runs in CI. Write the assertion before you trust the code.

## Critical gotchas (read before writing code)

- **Program id everywhere.** See step 1. This is most of the bugs.
- **ATAs differ.** A Token-2022 ATA is derived with `TOKEN_2022_PROGRAM_ID` and is a different address than a legacy ATA for the same owner+mint.
- **Some extensions are immutable after creation.** NonTransferable, PermanentDelegate, and the choice of program itself cannot be changed later. TransferFee can be changed by its config authority; the fee on an already-withheld transfer cannot.
- **TransferFee uses transferCheckedWithFee.** A plain `transferChecked` will fail or under-collect on a fee mint. You must pass the exact expected fee, computed as `amount * basisPoints / 10_000`, capped at `maximumFee`.
- **Fees are withheld on the recipient account**, then harvested to the mint and withdrawn by the authority. They are not auto-routed to a treasury wallet.
- **Decimals still matter.** All amounts are in base units. A "1%" fee is on the raw amount.

## Progressive disclosure (read when needed)

- [recipes.md](recipes.md) - copy-paste, tested code: create a fee mint, a metadata mint, a combined mint, mint and transfer, harvest and withdraw fees, read extension state.
- [extensions-reference.md](extensions-reference.md) - every extension: purpose, mutability, venue support, when to use, when not to.
- [client-integration.md](client-integration.md) - ATAs, reading extensions in a frontend, web3.js v1 vs v2 (kit), wallet display.
- [testing.md](testing.md) - in-process testing with bankrun and litesvm, the patterns the example tests use.
- [resources.md](resources.md) - official docs and source.

## Task routing

| User asks about... | Read |
|---|---|
| Token with a transfer fee | recipes.md, examples/01-02 |
| On-chain name/symbol/image | recipes.md, examples/03 |
| Token with fee AND metadata | recipes.md (combined recipe) |
| Collecting/withdrawing fees | recipes.md (harvest + withdraw) |
| Which extensions exist / can I change it later | extensions-reference.md |
| Soulbound / non-transferable token | extensions-reference.md |
| Gated or frozen-by-default distribution | extensions-reference.md (DefaultAccountState) |
| Royalties / allowlist on transfer | extensions-reference.md (TransferHook) |
| Reading extensions in a dApp | client-integration.md |
| web3.js v1 vs v2 / kit | client-integration.md |
| How do I test this | testing.md |
| Core program / Anchor / frontend basics | solana-dev-skill |

## Commands

| Command | Purpose |
|---|---|
| /create-token | Scaffold a Token-2022 mint with chosen extensions, with a verifying test |
| /inspect-token | Decode a mint or token account and print its extensions and state |

## Agents

| Agent | Purpose |
|---|---|
| token-architect | Choose the right extensions for a goal, weigh venue support and immutability |
| token-engineer | Implement and test the mint and client code |
