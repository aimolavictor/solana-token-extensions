/**
 * Token-2022 real-world launch token: a transfer fee AND on-chain metadata
 * on the same mint. Proves two extensions coexist and the mixed account
 * sizing (one fixed-length + one variable-length) is correct.
 *
 * Deterministic, no network. Run:  npx tsx 04-combined.bankrun.ts
 */
import { start } from 'solana-bankrun';
import { Keypair, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import {
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  getMintLen,
  LENGTH_SIZE,
  TYPE_SIZE,
  createInitializeTransferFeeConfigInstruction,
  createInitializeMetadataPointerInstruction,
  createInitializeMintInstruction,
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountInstruction,
  createMintToInstruction,
  createTransferCheckedWithFeeInstruction,
  unpackMint,
  unpackAccount,
  getTransferFeeConfig,
  getTransferFeeAmount,
  getExtensionData,
} from '@solana/spl-token';
import { pack, unpack, createInitializeInstruction, TokenMetadata } from '@solana/spl-token-metadata';

const DECIMALS = 6;
const FEE_BP = 50; // 0.5%
const MAX_FEE = BigInt(1000) * BigInt(10 ** DECIMALS);
const unit = (n: number) => BigInt(n) * BigInt(10 ** DECIMALS);
const ui = (raw: bigint) => Number(raw) / 10 ** DECIMALS;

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
    name: 'Launch Token',
    symbol: 'LAUNCH',
    uri: 'https://example.com/launch.json',
    additionalMetadata: [],
  };

  // Mixed sizing: two fixed-length extensions in the account length, the
  // variable-length metadata paid for in rent and appended by its init.
  const mintLen = getMintLen([ExtensionType.TransferFeeConfig, ExtensionType.MetadataPointer]);
  const metadataLen = TYPE_SIZE + LENGTH_SIZE + pack(metadata).length;
  const lamports = Number((await client.getRent()).minimumBalance(BigInt(mintLen + metadataLen)));

  await send(
    [
      SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: mint, space: mintLen, lamports, programId: TOKEN_2022_PROGRAM_ID }),
      createInitializeTransferFeeConfigInstruction(mint, payer.publicKey, payer.publicKey, FEE_BP, MAX_FEE, TOKEN_2022_PROGRAM_ID),
      createInitializeMetadataPointerInstruction(mint, payer.publicKey, mint, TOKEN_2022_PROGRAM_ID),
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
  console.log('launch mint:', mint.toBase58());

  const readMint = async () => {
    const raw = await client.getAccount(mint);
    const owner = raw!.owner instanceof PublicKey ? raw!.owner : new PublicKey(raw!.owner);
    return unpackMint(mint, { data: Buffer.from(raw!.data), owner, lamports: Number(raw!.lamports), executable: raw!.executable, rentEpoch: 0 } as any, TOKEN_2022_PROGRAM_ID);
  };
  const mintObj = await readMint();

  const feeConfig = getTransferFeeConfig(mintObj);
  const metaBytes = getExtensionData(ExtensionType.TokenMetadata, mintObj.tlvData);
  const onchainMeta = unpack(metaBytes!);
  check(!!feeConfig && feeConfig.newerTransferFee.transferFeeBasisPoints === FEE_BP, `fee config present at ${FEE_BP} bps`);
  check(onchainMeta.name === 'Launch Token' && onchainMeta.symbol === 'LAUNCH', 'metadata present on the same mint');

  // mint + transfer, confirm the fee actually withholds
  const sourceAta = getAssociatedTokenAddressSync(mint, payer.publicKey, false, TOKEN_2022_PROGRAM_ID);
  await send([createAssociatedTokenAccountInstruction(payer.publicKey, sourceAta, payer.publicKey, mint, TOKEN_2022_PROGRAM_ID)], [payer]);
  await send([createMintToInstruction(mint, sourceAta, payer.publicKey, unit(1_000_000), [], TOKEN_2022_PROGRAM_ID)], [payer]);

  const destOwner = Keypair.generate();
  const destAta = getAssociatedTokenAddressSync(mint, destOwner.publicKey, false, TOKEN_2022_PROGRAM_ID);
  await send([createAssociatedTokenAccountInstruction(payer.publicKey, destAta, destOwner.publicKey, mint, TOKEN_2022_PROGRAM_ID)], [payer]);

  const amount = unit(10_000);
  const rawFee = (amount * BigInt(FEE_BP)) / BigInt(10_000);
  const fee = rawFee > MAX_FEE ? MAX_FEE : rawFee;
  await send([createTransferCheckedWithFeeInstruction(sourceAta, mint, destAta, payer.publicKey, amount, DECIMALS, fee, [], TOKEN_2022_PROGRAM_ID)], [payer]);

  const rawDest = await client.getAccount(destAta);
  const ownerD = rawDest!.owner instanceof PublicKey ? rawDest!.owner : new PublicKey(rawDest!.owner);
  const destAcc = unpackAccount(destAta, { data: Buffer.from(rawDest!.data), owner: ownerD, lamports: Number(rawDest!.lamports), executable: rawDest!.executable, rentEpoch: 0 } as any, TOKEN_2022_PROGRAM_ID);
  const withheld = getTransferFeeAmount(destAcc);
  console.log('transferred', ui(amount), '| dest got', ui(destAcc.amount), '| withheld', withheld ? ui(withheld.withheldAmount) : 0);
  check(destAcc.amount === amount - fee, 'fee withheld on a token that also carries metadata');

  console.log(`\nALL ${passed} CHECKS PASSED`);
}

main().catch((e) => {
  console.error('ERROR', e);
  process.exit(1);
});
