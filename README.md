# solana-token-extensions

Token-2022 (Token Extensions) for Claude Code. Create and operate Solana mints with transfer fees, on-chain metadata, transfer hooks, interest, confidential balances, and more, backed by tested examples that run with no network.

## Overview

Token-2022 is Solana's token program with extensions. It is a separate on-chain program from the legacy Token program, with its own program id, and a mint is permanently tied to one or the other at creation. Token-2022 adds features the legacy program never had: fees on transfer, metadata stored in the mint itself, hooks that call your program on every move, interest display, soulbound tokens, frozen-by-default accounts, a permanent delegate, and confidential transfers.

Those features come with sharp edges. The same mistakes break most integrations: forgetting to pass the Token-2022 program id to an instruction or an address derivation, sizing the mint account wrong for variable-length metadata, ordering the init instructions wrong, or assuming an extension can be changed after creation when it cannot.

This skill encodes the patterns that work and the gotchas that bite, and it ships runnable examples that prove the code. When Claude generates a Token-2022 mint, it mirrors a tested example instead of inventing an API shape.

- Token-2022: `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`
- Legacy Token: `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`

## What's included

| File | What it covers |
|---|---|
| [skill/SKILL.md](skill/SKILL.md) | Entry point. When to use Token-2022 vs legacy, the extensions grouped, the operating procedure, the critical gotchas, and task routing. |
| [skill/recipes.md](skill/recipes.md) | Copy-paste, tested code: create a fee mint, a metadata mint, a combined mint, mint and transfer, harvest and withdraw fees, read extension state. |
| [skill/extensions-reference.md](skill/extensions-reference.md) | Every extension: purpose, mutability, venue support, when to use and when not to. |
| [skill/client-integration.md](skill/client-integration.md) | ATAs, reading extensions in a frontend, web3.js v1 vs v2 (kit), wallet display. |
| [skill/testing.md](skill/testing.md) | In-process testing with solana-bankrun and litesvm, the patterns the example tests use. |
| [skill/resources.md](skill/resources.md) | Official docs and source. |

## Tested, reproducibly

This is the part that makes the skill trustworthy. The examples in [`examples/`](examples) are not snippets pasted from a blog. They run as tests under [solana-bankrun](https://github.com/kevinheavey/solana-bankrun), in-process, with no validator, no airdrop, and no faucet. They pass deterministically and run in CI. When the skill tells Claude how to build a mint, that instruction is backed by a test that builds it and reads the state back.

```
cd examples
npm install
npm test
```

| Example | Proves |
|---|---|
| [`01-transfer-fee-token.ts`](examples/01-transfer-fee-token.ts) | Builds a TransferFeeConfig mint: account sizing with `getMintLen`, the `Initialize*` extension instruction before `InitializeMint`, the program id on every call. |
| [`02-transfer-fee.bankrun.ts`](examples/02-transfer-fee.bankrun.ts) | Mints, transfers with `transferCheckedWithFee`, and asserts the withheld fee equals `amount * basisPoints / 10_000` capped at `maximumFee`. |
| [`03-metadata.bankrun.ts`](examples/03-metadata.bankrun.ts) | Builds a MetadataPointer + TokenMetadata mint: rent for the variable-length metadata, the metadata `createInitializeInstruction` after `InitializeMint`, then unpacks and asserts name, symbol, and URI. |
| [`04-combined.bankrun.ts`](examples/04-combined.bankrun.ts) | Builds one mint with both a transfer fee and on-chain metadata, the case where sizing and instruction ordering interact, and verifies both extensions read back correctly. |
| [`05-withdraw-fees.bankrun.ts`](examples/05-withdraw-fees.bankrun.ts) | Harvests withheld fees from holder accounts to the mint, then withdraws them to a collector account. |

If an example stops passing, the skill is wrong and gets fixed. That is the whole point.

## Installation

Two scripts, same as the rest of the kit.

```bash
./install.sh         # standard: minimal prompts, default location, good for automation
./install-custom.sh  # custom: choose the install location and review dependencies
```

Use `./install-custom.sh` if you have an existing Claude Code setup. It detects what is already installed and lets you pick where the skill, agents, commands, and rules go, so it will not clobber anything.

## Default stack (June 2026)

| Layer | Choice |
|---|---|
| Client (classic) | `@solana/web3.js` 1.98.x |
| Client (new builds) | `@solana/kit` (web3.js v2) |
| Token instructions | `@solana/spl-token` 0.4.x |
| Metadata interface | `@solana/spl-token-metadata` 0.1.x |
| Testing (v1) | `solana-bankrun` |
| Testing (v2) | `litesvm` |

All testing is in-process. No network, no faucet, no airdrop.

## Agents

| Agent | Model | Purpose |
|---|---|---|
| token-architect | opus | Choose the right extensions for a goal, weigh venue support and immutability, decide Token-2022 vs legacy. |
| token-engineer | sonnet | Implement and test the mint and the client code against the tested patterns. |

## Commands

| Command | Purpose |
|---|---|
| `/create-token` | Scaffold a Token-2022 mint with chosen extensions, with a verifying test. |
| `/inspect-token` | Decode a mint or token account and print its extensions and state. |

## Usage examples

Natural prompts that route into this skill:

- "Create a token with a 1% transfer fee and on-chain metadata."
- "Make a soulbound token that holders can never transfer."
- "I have a mint address. Tell me which extensions it has and whether I can still change them."
- "Set up a token whose accounts start frozen until I thaw them, for a gated airdrop."

## Repository structure

```
solana-token-extensions/
├── skill/
│   ├── SKILL.md                  # entry point and routing
│   ├── recipes.md                # tested, copy-paste code
│   ├── extensions-reference.md   # per-extension reference
│   ├── client-integration.md     # frontend and kit patterns
│   ├── testing.md                # bankrun and litesvm
│   └── resources.md              # docs and source
├── examples/
│   ├── 01-transfer-fee-token.ts     # live devnet demo
│   ├── 02-transfer-fee.bankrun.ts
│   ├── 03-metadata.bankrun.ts
│   ├── 04-combined.bankrun.ts
│   ├── 05-withdraw-fees.bankrun.ts
│   ├── run-tests.sh
│   └── package.json
├── agents/
│   ├── token-architect.md
│   └── token-engineer.md
├── commands/
│   ├── create-token.md
│   └── inspect-token.md
├── rules/
│   └── typescript.md
├── install.sh
├── install-custom.sh
├── CLAUDE.md
├── README.md
└── LICENSE
```

## License

MIT. See [LICENSE](LICENSE).

---

Contributed to the [Solana AI Kit](https://github.com/solanabr/solana-claude).
