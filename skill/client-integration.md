# Client integration

How a dApp or script reads and uses a Token-2022 mint. The rule from the rest of the skill holds here too: pass `TOKEN_2022_PROGRAM_ID` to every derivation and unpacker.

## Know which program owns the mint

A mint belongs to either the legacy Token program or Token-2022. Do not guess. Fetch the mint account and check its owner.

```ts
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from '@solana/spl-token';

const info = await connection.getAccountInfo(mint);
const programId = info!.owner.equals(TOKEN_2022_PROGRAM_ID) ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
```

Use that `programId` for every following call. A Token-2022 mint read with the legacy program id fails to parse.

## Derive the right ATA

```ts
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
const ata = getAssociatedTokenAddressSync(mint, owner, false, TOKEN_2022_PROGRAM_ID);
```

This is a different address than the legacy ATA for the same owner and mint. Create it with `createAssociatedTokenAccountInstruction(payer, ata, owner, mint, TOKEN_2022_PROGRAM_ID)` if it does not exist.

## Read extension state

With a `Connection`, `getMint` returns the parsed mint including its extension TLV data.

```ts
import { getMint, getTransferFeeConfig, getMetadataPointerState, getTokenMetadata } from '@solana/spl-token';

const mintState = await getMint(connection, mint, 'confirmed', TOKEN_2022_PROGRAM_ID);
const fee = getTransferFeeConfig(mintState);          // null if absent
const pointer = getMetadataPointerState(mintState);   // where metadata lives
const metadata = await getTokenMetadata(connection, mint); // { name, symbol, uri, additionalMetadata }
```

The extension getters return `null` when the extension is not on the mint. Branch on that, never assume.

## Transfer from a frontend

On a fee mint use `transferCheckedWithFee` and pass the computed fee. On a plain mint use `transferChecked`. If you do not know, read the mint first and pick based on whether `getTransferFeeConfig` is null.

```ts
const fee = (amount * BigInt(basisPoints)) / 10_000n;
const charged = fee > maximumFee ? maximumFee : fee;
const ix = createTransferCheckedWithFeeInstruction(src, mint, dst, owner, amount, decimals, charged, [], TOKEN_2022_PROGRAM_ID);
```

## Display it honestly

- Pull `name`, `symbol`, and `uri` from the on-chain metadata for the token's identity.
- If the mint has a transfer fee, show it before the user sends, so the received amount is not a surprise.
- If the mint is non-transferable, disable the send button and say why.

## web3.js v1 vs v2 (kit)

- The classic API is `@solana/web3.js` 1.98.x with `@solana/spl-token` 0.4.x. The examples in this skill use this, paired with solana-bankrun for tests.
- For new builds, `@solana/kit` (web3.js v2) uses base58 `Address` strings and a different transaction model, with the `@solana-program/token-2022` client. The Token-2022 rules are the same; only the surface syntax changes.

## Wallet and venue support

Not every wallet renders Token-2022 metadata, and not every DEX or CEX supports every extension. Transfer hooks and confidential transfers have the thinnest support. Before shipping a token with exotic extensions, confirm the wallets and venues your users rely on actually handle it.
