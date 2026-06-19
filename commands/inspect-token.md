---
description: "Decode a Token-2022 mint or token account and print its extensions and state"
---

# Inspect a Token-2022 account

Decode a mint or token account that belongs to the Token-2022 program and print which extensions it carries plus their state. This is read-only. You need a public address and an RPC endpoint (or a bankrun client). No private key, no signing, no transaction.

## When to use this

- You have an address and want to know if it is a Token-2022 mint or a token account.
- You want to read a transfer fee config, metadata, metadata pointer, default account state, or any other extension without trusting a block explorer.
- You are debugging a mint you created and want to confirm the extensions initialized the way you expected.

## How it works

Token-2022 stores extensions as TLV (type-length-value) data appended after the base mint or account struct. The base struct is a fixed size; everything after it is extension data. You fetch the raw account bytes once, then decode entirely offline:

1. Fetch the account info for the address (`getAccountInfo`).
2. Unpack the base struct with `unpackMint` or `unpackAccount`, passing `TOKEN_2022_PROGRAM_ID`. The unpacker reads the TLV region and exposes it as `tlvData`.
3. Call `getExtensionTypes(tlvData)` to enumerate which extensions are present.
4. For each extension you care about, pull its state with the matching helper (`getTransferFeeConfig`, `getMetadataPointerState`, `getDefaultAccountState`, etc.) or read its raw bytes with `getExtensionData` and unpack them (`spl-token-metadata`'s `unpack` for `TokenMetadata`).

Pass `TOKEN_2022_PROGRAM_ID` to the unpacker. If you pass the legacy program id (or let it default), the unpack fails or ignores the extension region, and you get nothing useful.

## Code

```ts
import { Connection, PublicKey } from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  unpackMint,
  getExtensionTypes,
  getTransferFeeConfig,
  getMetadataPointerState,
  getDefaultAccountState,
  getExtensionData,
  ExtensionType,
} from "@solana/spl-token";
import { unpack as unpackTokenMetadata } from "@solana/spl-token-metadata";

// Works with a Connection or any client exposing getAccountInfo,
// including a solana-bankrun BanksClient (see testing.md).
async function inspectMint(connection: Connection, address: PublicKey) {
  const info = await connection.getAccountInfo(address);
  if (!info) throw new Error("account not found");
  if (!info.owner.equals(TOKEN_2022_PROGRAM_ID)) {
    throw new Error(`not a Token-2022 account, owner is ${info.owner.toBase58()}`);
  }

  // Decode offline. The third arg is the program id; it must be Token-2022.
  const mint = unpackMint(address, info, TOKEN_2022_PROGRAM_ID);

  const extensions = getExtensionTypes(mint.tlvData);
  console.log("extensions:", extensions.map((e) => ExtensionType[e]));

  const fee = getTransferFeeConfig(mint);
  if (fee) {
    const cfg = fee.newerTransferFee;
    console.log("transfer fee:", {
      basisPoints: cfg.transferFeeBasisPoints,
      maximumFee: cfg.maximumFee.toString(),
      withheldOnMint: fee.withheldAmount.toString(),
    });
  }

  const pointer = getMetadataPointerState(mint);
  if (pointer) {
    console.log("metadata pointer ->", pointer.metadataAddress?.toBase58());
  }

  const das = getDefaultAccountState(mint);
  if (das) {
    console.log("default account state:", das.state);
  }

  // Metadata stored on the mint itself (MetadataPointer -> mint address).
  const metaBytes = getExtensionData(ExtensionType.TokenMetadata, mint.tlvData);
  if (metaBytes) {
    const md = unpackTokenMetadata(metaBytes);
    console.log("metadata:", {
      name: md.name,
      symbol: md.symbol,
      uri: md.uri,
      additional: md.additionalMetadata,
    });
  }
}
```

For a token account instead of a mint, swap `unpackMint` for `unpackAccount(address, info, TOKEN_2022_PROGRAM_ID)` and read account-level extensions (`ImmutableOwner`, `MemoTransfer`, `CpiGuard`) plus the per-account withheld fee amount via `getTransferFeeAmount(account)`.

## Notes

- Read-only. The only inputs are an address and a way to fetch account bytes. Nothing is signed.
- The same code runs against a `BanksClient` in tests. Fetch the account from the client, wrap the bytes in an `AccountInfo`-shaped object, and pass it to `unpackMint` / `unpackAccount`. See testing.md.
- A mint belongs to exactly one program. If `owner` is the legacy Token program (`TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`) there are no extensions to read; if it is Token-2022 (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`) use the code above.
- `getExtensionTypes` returns numeric `ExtensionType` values; index into `ExtensionType` to print readable names.
- If `getExtensionData` returns null for a type, that extension is not present on the account, so guard every read.
