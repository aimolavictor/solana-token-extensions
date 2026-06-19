/**
 * Token-2022 Metadata, stored inside the mint (MetadataPointer + TokenMetadata).
 *
 * The gotcha this proves: the account is created sized for the fixed extension,
 * funded with rent for the variable metadata, then the metadata init reallocs it.
 * Get this wrong and you get "account too small" or you overpay rent.
 *
 * Deterministic, no network. Run:  npx tsx 03-metadata.bankrun.ts
 */
import { start } from 'solana-bankrun';
import { Keypair, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import {
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  getMintLen,
  LENGTH_SIZE,
  TYPE_SIZE,
  createInitializeMetadataPointerInstruction,
  createInitializeMintInstruction,
  unpackMint,
  getMetadataPointerState,
  getExtensionData,
} from '@solana/spl-token';
import { pack, unpack, createInitializeInstruction, TokenMetadata } from '@solana/spl-token-metadata';

const DECIMALS = 0;
let passed = 0;
const check = (c: boolean, m: string) => {
  if (c) { passed++; console.log('  PASS:', m); } else { console.error('  FAIL:', m); process.exit(1); }
};

async function main() {
  const ctx = await start([], []);
  const client = ctx.banksClient;
  const payer = ctx.payer;
  const send = async (ixs: any[], signers: Keypair[]) => {
    const tx = new Transaction();
    tx.recentBlockhash = (await client.getLatestBlockhash())![0];
    tx.feePayer = payer.publicKey;
    tx.add(...ixs);
    tx.sign(...signers);
    return client.processTransaction(tx);
  };

  const mintKp = Keypair.generate();
  const mint = mintKp.publicKey;

  const metadata: TokenMetadata = {
    mint,
    name: 'Aimola Test Token',
    symbol: 'AIMO',
    uri: 'https://example.com/aimo.json',
    additionalMetadata: [],
  };

  // Size: fixed extension goes in the account length; the variable metadata is
  // paid for in rent but appended by the init-metadata instruction via realloc.
  const mintLen = getMintLen([ExtensionType.MetadataPointer]);
  const metadataLen = TYPE_SIZE + LENGTH_SIZE + pack(metadata).length;
  const lamports = Number((await client.getRent()).minimumBalance(BigInt(mintLen + metadataLen)));

  await send(
    [
      SystemProgram.createAccount({
        fromPubkey: payer.publicKey,
        newAccountPubkey: mint,
        space: mintLen, // only the fixed part here
        lamports, // but funded for fixed + metadata
        programId: TOKEN_2022_PROGRAM_ID,
      }),
      createInitializeMetadataPointerInstruction(mint, payer.publicKey, mint, TOKEN_2022_PROGRAM_ID), // points at itself
      createInitializeMintInstruction(mint, DECIMALS, payer.publicKey, null, TOKEN_2022_PROGRAM_ID),
      createInitializeInstruction({
        programId: TOKEN_2022_PROGRAM_ID,
        metadata: mint,
        updateAuthority: payer.publicKey,
        mint,
        mintAuthority: payer.publicKey,
        name: metadata.name,
        symbol: metadata.symbol,
        uri: metadata.uri,
      }),
    ],
    [payer, mintKp],
  );
  console.log('mint with metadata:', mint.toBase58());

  // Read it back from the mint account (offline unpack, no RPC).
  const raw = await client.getAccount(mint);
  const ownerPk = raw!.owner instanceof PublicKey ? raw!.owner : new PublicKey(raw!.owner);
  const accInfo = { data: Buffer.from(raw!.data), owner: ownerPk, lamports: Number(raw!.lamports), executable: raw!.executable, rentEpoch: 0 } as any;
  const mintObj = unpackMint(mint, accInfo, TOKEN_2022_PROGRAM_ID);

  const pointer = getMetadataPointerState(mintObj);
  const metaBytes = getExtensionData(ExtensionType.TokenMetadata, mintObj.tlvData);
  const onchain = unpack(metaBytes!);

  console.log('on-chain:', onchain.name, '/', onchain.symbol, '/', onchain.uri);
  check(!!pointer && !!pointer.metadataAddress && pointer.metadataAddress.equals(mint), 'metadata pointer points to the mint itself');
  check(onchain.name === metadata.name, 'on-chain name matches');
  check(onchain.symbol === metadata.symbol, 'on-chain symbol matches');
  check(onchain.uri === metadata.uri, 'on-chain uri matches');

  console.log(`\nALL ${passed} CHECKS PASSED`);
}

main().catch((e) => {
  console.error('ERROR', e);
  process.exit(1);
});
