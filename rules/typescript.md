---
name: typescript
description: TypeScript conventions for Token-2022 / Token Extensions work
---

# TypeScript conventions for Token-2022

Token-2022 is a separate program from the legacy Token program. The single
mistake that breaks almost every Token-2022 script is forgetting that. These
rules exist to keep that from happening.

## Always pass the program id

Token-2022 lives at `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`. The legacy
Token program lives at `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`. They are
different programs. A mint belongs to exactly one of them, chosen at creation,
and it cannot be migrated.

Pass `TOKEN_2022_PROGRAM_ID` explicitly to every instruction builder, every ATA
derivation, and every unpacker. Most spl-token functions default to the legacy
program id when you leave the argument off, so an omission does not error, it
silently builds an instruction for the wrong program.

```ts
import {
  TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  createTransferCheckedInstruction,
} from '@solana/spl-token';

// ATA on Token-2022 is a different address than the legacy ATA for the same owner+mint.
const ata = getAssociatedTokenAddressSync(
  mint,
  owner,
  false,
  TOKEN_2022_PROGRAM_ID,
);

const ix = createTransferCheckedInstruction(
  source,
  mint,
  destination,
  owner,
  amount,
  decimals,
  [],
  TOKEN_2022_PROGRAM_ID,
);
```

Do not assume an ATA exists at the legacy address. Derive it with the Token-2022
program id and check that account.

## Amounts are bigint, always in base units

All token amounts are unsigned 64-bit integers on chain. Represent them as
`bigint` in base units, never `number`. A mint with 6 decimals means 1 whole
token is `1_000_000n`.

```ts
const decimals = 6;
const oneToken = 10n ** BigInt(decimals); // 1_000_000n
const amount = 25n * oneToken;
```

Do not convert amounts through `number` for arithmetic. `number` loses precision
above 2^53 and will produce wrong balances. Use bigint end to end and only
format to a decimal string at the display boundary.

## Read on-chain state with the offline unpackers

Do not assume what is on a mint or account. Fetch the raw account and decode it
with the offline unpackers, passing the program id.

```ts
import {
  unpackMint,
  unpackAccount,
  getTransferFeeConfig,
  getMetadataPointerState,
} from '@solana/spl-token';

const info = await connection.getAccountInfo(mint);
if (!info) throw new Error('mint not found');

const mintState = unpackMint(mint, info, TOKEN_2022_PROGRAM_ID);
const feeConfig = getTransferFeeConfig(mintState); // null if the extension is absent
```

`unpackMint` and `unpackAccount` take the address, the fetched `AccountInfo`, and
the program id. The extension getters return `null` when the extension is not
present, so branch on that instead of assuming the data is there.

## Compute transfer fees explicitly

On a mint with `TransferFeeConfig`, a plain `transferChecked` fails. You must use
`transferCheckedWithFee` and supply the fee you calculated. The fee is
`amount * basisPoints / 10000`, capped at `maximumFee`. Keep it in bigint.

```ts
function feeFor(amount: bigint, basisPoints: number, maximumFee: bigint): bigint {
  const fee = (amount * BigInt(basisPoints)) / 10_000n;
  return fee > maximumFee ? maximumFee : fee;
}
```

Note how fees move. The fee is withheld on the recipient token account, not sent
to a treasury. The withdraw authority harvests withheld amounts from accounts to
the mint, then withdraws from the mint to a destination. There is no automatic
routing to a treasury account.

## Sizing mints and account creation

Size a mint with `getMintLen([...extensionTypes])` for fixed-length extensions and
pay rent for that size. Variable-length metadata is different: `MetadataPointer`
is fixed length and counts in `getMintLen`, but the `TokenMetadata` itself is
appended by its own init instruction via realloc, so you must fund the rent for
the metadata bytes on top of the base mint size.

Ordering matters and is easy to get wrong:

- Extension init instructions go before `InitializeMint`.
- `initializeMetadataPointer` is an extension init, so it goes before `InitializeMint`.
- `initializeMetadata` (the TokenMetadata data) goes after `InitializeMint`.

`NonTransferable` and `PermanentDelegate` are immutable once set on a mint. There
is no instruction to remove them, so decide before creation.

## Handle the common failure modes

Write code that fails with a clear message for these, because the raw program
errors are not obvious:

- Account too small: the mint or token account was created without room for the
  extension, or metadata rent was not funded. Size with `getMintLen` and fund the
  metadata bytes.
- Wrong program id: an instruction, ATA derivation, or unpacker defaulted to the
  legacy program. Pass `TOKEN_2022_PROGRAM_ID` everywhere.
- `transferChecked` on a fee mint: switch to `transferCheckedWithFee` and pass the
  computed fee.
- Missing extension data: the getter returned `null`. Check for it before reading
  fields off the result.

## Keys and RPC URLs live in env

Keep secret keys and RPC URLs in environment variables, never hardcoded and never
committed. Read them at startup and fail fast if they are missing.

```ts
const rpcUrl = process.env.RPC_URL;
if (!rpcUrl) throw new Error('RPC_URL is not set');
```

Provide a `.env.example` with the variable names and no real values.

## Library choice

Prefer `@solana/kit` (web3.js v2) for new code. The skill's tested examples use
`@solana/web3.js` 1.98.x (the classic API) with `@solana/spl-token` 0.4.x and
`@solana/spl-token-metadata` 0.1.x, so the snippets in the docs are v1. The
Token-2022 rules above apply to both APIs; only the surface syntax changes.

## Tooling

Format with Prettier. Lint with ESLint. Use conventional commits
(`feat:`, `fix:`, `docs:`, `test:`, `chore:`).
