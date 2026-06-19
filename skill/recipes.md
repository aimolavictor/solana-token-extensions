# Recipes

Copy-paste patterns for Token-2022. Every pattern here mirrors a runnable test in [`examples/`](../examples) that passes against the real program via solana-bankrun. When you generate code, follow these shapes.

All amounts are bigint in base units. A token with `DECIMALS = 9` and a UI amount of 1 is `1_000_000_000n`.

## Setup

```ts
import { Connection, Keypair, SystemProgram, Transaction, sendAndConfirmTransaction } from '@solana/web3.js';
import {
  ExtensionType, TOKEN_2022_PROGRAM_ID, getMintLen, LENGTH_SIZE, TYPE_SIZE,
  createInitializeTransferFeeConfigInstruction, createInitializeMetadataPointerInstruction,
  createInitializeMintInstruction, getAssociatedTokenAddressSync,
  createAssociatedTokenAccountInstruction, createMintToInstruction,
  createTransferCheckedWithFeeInstruction, unpackMint, unpackAccount,
  getTransferFeeConfig, getTransferFeeAmount, getExtensionData,
} from '@solana/spl-token';
import { pack, unpack, createInitializeInstruction, TokenMetadata } from '@solana/spl-token-metadata';
```

The one rule that prevents most bugs: **pass `TOKEN_2022_PROGRAM_ID` to every instruction, every ATA derivation, and every unpacker.** Leaving it off silently uses the legacy program and resolves the wrong account.

## Recipe 1: a mint with a transfer fee

Fixed-length extension only, so the account length comes straight from `getMintLen`. Order: create the account, init the extension, then init the mint. (Tested in `examples/02-transfer-fee.bankrun.ts`.)

```ts
const DECIMALS = 9;
const FEE_BP = 100;                                  // 1% = 100 / 10_000
const MAX_FEE = 100n * 10n ** BigInt(DECIMALS);      // cap the per-transfer fee

const mintKp = Keypair.generate();
const mint = mintKp.publicKey;
const mintLen = getMintLen([ExtensionType.TransferFeeConfig]);
const lamports = await connection.getMinimumBalanceForRentExemption(mintLen);

const tx = new Transaction().add(
  SystemProgram.createAccount({
    fromPubkey: payer.publicKey, newAccountPubkey: mint,
    space: mintLen, lamports, programId: TOKEN_2022_PROGRAM_ID,
  }),
  createInitializeTransferFeeConfigInstruction(
    mint,
    payer.publicKey, // fee config authority (can change the fee later)
    payer.publicKey, // withdraw withheld authority (collects fees)
    FEE_BP, MAX_FEE, TOKEN_2022_PROGRAM_ID,
  ),
  createInitializeMintInstruction(mint, DECIMALS, payer.publicKey, null, TOKEN_2022_PROGRAM_ID),
);
await sendAndConfirmTransaction(connection, tx, [payer, mintKp]);
```

## Recipe 2: a mint with on-chain metadata

The metadata is variable-length. Create the account sized for the fixed `MetadataPointer`, but fund it with rent for the metadata too. The `createInitializeInstruction` from `spl-token-metadata` appends the metadata and the program reallocs. The metadata init must come AFTER `InitializeMint`. (Tested in `examples/03-metadata.bankrun.ts`.)

```ts
const metadata: TokenMetadata = {
  mint, name: 'My Token', symbol: 'MYT',
  uri: 'https://example.com/myt.json', additionalMetadata: [],
};

const mintLen = getMintLen([ExtensionType.MetadataPointer]);
const metadataLen = TYPE_SIZE + LENGTH_SIZE + pack(metadata).length;
const lamports = await connection.getMinimumBalanceForRentExemption(mintLen + metadataLen);

const tx = new Transaction().add(
  SystemProgram.createAccount({
    fromPubkey: payer.publicKey, newAccountPubkey: mint,
    space: mintLen,            // only the fixed part
    lamports,                  // but funded for fixed + metadata
    programId: TOKEN_2022_PROGRAM_ID,
  }),
  createInitializeMetadataPointerInstruction(mint, payer.publicKey, mint, TOKEN_2022_PROGRAM_ID), // points at itself
  createInitializeMintInstruction(mint, DECIMALS, payer.publicKey, null, TOKEN_2022_PROGRAM_ID),
  createInitializeInstruction({
    programId: TOKEN_2022_PROGRAM_ID, metadata: mint, mint,
    mintAuthority: payer.publicKey, updateAuthority: payer.publicKey,
    name: metadata.name, symbol: metadata.symbol, uri: metadata.uri,
  }),
);
await sendAndConfirmTransaction(connection, tx, [payer, mintKp]);
```

## Recipe 3: a launch token (fee + metadata together)

The common real case. Two fixed-length extensions go into `getMintLen`, the metadata is funded as rent and appended. (Tested in `examples/04-combined.bankrun.ts`.)

```ts
const mintLen = getMintLen([ExtensionType.TransferFeeConfig, ExtensionType.MetadataPointer]);
const metadataLen = TYPE_SIZE + LENGTH_SIZE + pack(metadata).length;
const lamports = await connection.getMinimumBalanceForRentExemption(mintLen + metadataLen);

const tx = new Transaction().add(
  SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: mint, space: mintLen, lamports, programId: TOKEN_2022_PROGRAM_ID }),
  createInitializeTransferFeeConfigInstruction(mint, payer.publicKey, payer.publicKey, FEE_BP, MAX_FEE, TOKEN_2022_PROGRAM_ID),
  createInitializeMetadataPointerInstruction(mint, payer.publicKey, mint, TOKEN_2022_PROGRAM_ID),
  createInitializeMintInstruction(mint, DECIMALS, payer.publicKey, null, TOKEN_2022_PROGRAM_ID),
  createInitializeInstruction({ programId: TOKEN_2022_PROGRAM_ID, metadata: mint, mint, mintAuthority: payer.publicKey, updateAuthority: payer.publicKey, name: metadata.name, symbol: metadata.symbol, uri: metadata.uri }),
);
await sendAndConfirmTransaction(connection, tx, [payer, mintKp]);
```

The rule: all extension init instructions before `InitializeMint`, the metadata init after it.

## Recipe 4: mint and transfer with a fee

ATAs need the program id. Transfers on a fee mint use `transferCheckedWithFee`, and you pass the exact fee. A plain `transferChecked` will not work right on a fee mint.

```ts
const sourceAta = getAssociatedTokenAddressSync(mint, payer.publicKey, false, TOKEN_2022_PROGRAM_ID);
// create the ATA with createAssociatedTokenAccountInstruction(payer, sourceAta, owner, mint, TOKEN_2022_PROGRAM_ID)
// mint with createMintToInstruction(mint, sourceAta, payer.publicKey, amount, [], TOKEN_2022_PROGRAM_ID)

const amount = 100n * 10n ** BigInt(DECIMALS);
const rawFee = (amount * BigInt(FEE_BP)) / 10_000n;
const fee = rawFee > MAX_FEE ? MAX_FEE : rawFee;

const ix = createTransferCheckedWithFeeInstruction(
  sourceAta, mint, destAta, owner, amount, DECIMALS, fee, [], TOKEN_2022_PROGRAM_ID,
);
```

The fee is withheld on the destination account, not sent anywhere yet. See Recipe 6 to collect it.

## Recipe 5: read extension state back (offline, no private key)

Verify what you built. Unpack the account from its raw bytes, no RPC writes. This is how the tests assert, and how a frontend reads.

```ts
// mint extensions
const mintObj = unpackMint(mint, accountInfo, TOKEN_2022_PROGRAM_ID);
const feeConfig = getTransferFeeConfig(mintObj);            // .newerTransferFee.transferFeeBasisPoints
const metaBytes = getExtensionData(ExtensionType.TokenMetadata, mintObj.tlvData);
const metadata = metaBytes ? unpack(metaBytes) : null;     // { name, symbol, uri, ... }

// token-account extensions
const acc = unpackAccount(tokenAccount, accountInfo, TOKEN_2022_PROGRAM_ID);
const withheld = getTransferFeeAmount(acc);                 // .withheldAmount
```

`accountInfo` is the standard `{ data, owner, lamports, executable }`. With a `Connection` use `getMint` / `getAccount`; in a bankrun/litesvm test, build it from the client's `getAccount` bytes.

## Recipe 6: collect the withheld fees

Fees accumulate on holder accounts. The flow is: harvest them from the accounts to the mint, then the withdraw authority withdraws them out. (Helpers: `withdrawWithheldTokensFromAccounts`, `harvestWithheldTokensToMint`, `withdrawWithheldTokensFromMint`.) Covered by `examples/05-withdraw-fees.bankrun.ts`.

```ts
// 1) move withheld fees from holder accounts into the mint
await harvestWithheldTokensToMint(connection, payer, mint, [holderAta], [], undefined, TOKEN_2022_PROGRAM_ID);
// 2) the withdraw authority pulls them out of the mint to a destination account
await withdrawWithheldTokensFromMint(connection, payer, mint, destAta, withdrawAuthority, [], undefined, TOKEN_2022_PROGRAM_ID);
```
