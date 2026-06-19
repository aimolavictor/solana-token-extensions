/**
 * Token-2022 Transfer Fee collection: harvest withheld fees from holder
 * accounts to the mint, then withdraw them to a collector account.
 *
 * Deterministic, no network. Run:  npx tsx 05-withdraw-fees.bankrun.ts
 */
import { start } from 'solana-bankrun';
import { Keypair, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import {
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  getMintLen,
  createInitializeTransferFeeConfigInstruction,
  createInitializeMintInstruction,
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountInstruction,
  createMintToInstruction,
  createTransferCheckedWithFeeInstruction,
  createHarvestWithheldTokensToMintInstruction,
  createWithdrawWithheldTokensFromMintInstruction,
  unpackAccount,
  getTransferFeeAmount,
} from '@solana/spl-token';

const DECIMALS = 9;
const FEE_BP = 100;
const MAX_FEE = 100n * 10n ** BigInt(DECIMALS);
const unit = (n: number) => BigInt(n) * 10n ** BigInt(DECIMALS);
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
  const readToken = async (addr: PublicKey) => {
    const raw = await client.getAccount(addr);
    const owner = raw!.owner instanceof PublicKey ? raw!.owner : new PublicKey(raw!.owner);
    return unpackAccount(addr, { data: Buffer.from(raw!.data), owner, lamports: Number(raw!.lamports), executable: raw!.executable, rentEpoch: 0 } as any, TOKEN_2022_PROGRAM_ID);
  };

  // fee mint
  const mintKp = Keypair.generate();
  const mint = mintKp.publicKey;
  const mintLen = getMintLen([ExtensionType.TransferFeeConfig]);
  const lamports = Number((await client.getRent()).minimumBalance(BigInt(mintLen)));
  await send([
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: mint, space: mintLen, lamports, programId: TOKEN_2022_PROGRAM_ID }),
    createInitializeTransferFeeConfigInstruction(mint, payer.publicKey, payer.publicKey, FEE_BP, MAX_FEE, TOKEN_2022_PROGRAM_ID),
    createInitializeMintInstruction(mint, DECIMALS, payer.publicKey, null, TOKEN_2022_PROGRAM_ID),
  ], [payer, mintKp]);

  // source -> mint 1000, transfer 100 (fee 1 withheld on dest)
  const sourceAta = getAssociatedTokenAddressSync(mint, payer.publicKey, false, TOKEN_2022_PROGRAM_ID);
  await send([createAssociatedTokenAccountInstruction(payer.publicKey, sourceAta, payer.publicKey, mint, TOKEN_2022_PROGRAM_ID)], [payer]);
  await send([createMintToInstruction(mint, sourceAta, payer.publicKey, unit(1000), [], TOKEN_2022_PROGRAM_ID)], [payer]);

  const destOwner = Keypair.generate();
  const destAta = getAssociatedTokenAddressSync(mint, destOwner.publicKey, false, TOKEN_2022_PROGRAM_ID);
  await send([createAssociatedTokenAccountInstruction(payer.publicKey, destAta, destOwner.publicKey, mint, TOKEN_2022_PROGRAM_ID)], [payer]);

  const amount = unit(100);
  const fee = ((amount * BigInt(FEE_BP)) / 10_000n) > MAX_FEE ? MAX_FEE : (amount * BigInt(FEE_BP)) / 10_000n;
  await send([createTransferCheckedWithFeeInstruction(sourceAta, mint, destAta, payer.publicKey, amount, DECIMALS, fee, [], TOKEN_2022_PROGRAM_ID)], [payer]);
  check((getTransferFeeAmount(await readToken(destAta))?.withheldAmount ?? 0n) === fee, `fee of ${ui(fee)} withheld on dest`);

  // 1) harvest withheld fees from the holder account into the mint (permissionless)
  await send([createHarvestWithheldTokensToMintInstruction(mint, [destAta], TOKEN_2022_PROGRAM_ID)], [payer]);
  check((getTransferFeeAmount(await readToken(destAta))?.withheldAmount ?? 0n) === 0n, 'dest withheld cleared after harvest');

  // 2) withdraw authority pulls the fees from the mint to a collector account
  const collectorOwner = Keypair.generate();
  const collectorAta = getAssociatedTokenAddressSync(mint, collectorOwner.publicKey, false, TOKEN_2022_PROGRAM_ID);
  await send([createAssociatedTokenAccountInstruction(payer.publicKey, collectorAta, collectorOwner.publicKey, mint, TOKEN_2022_PROGRAM_ID)], [payer]);
  await send([createWithdrawWithheldTokensFromMintInstruction(mint, collectorAta, payer.publicKey, [], TOKEN_2022_PROGRAM_ID)], [payer]);

  const collected = (await readToken(collectorAta)).amount;
  console.log('collected to fee account:', ui(collected));
  check(collected === fee, `collector received the ${ui(fee)} fee`);

  console.log(`\nALL ${passed} CHECKS PASSED`);
}

main().catch((e) => { console.error('ERROR', e); process.exit(1); });
