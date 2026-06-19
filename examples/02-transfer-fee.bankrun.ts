/**
 * Token-2022 Transfer Fee, end to end, as a deterministic test.
 *
 * Runs the full lifecycle against solana-bankrun (an in-process Solana VM):
 *   create mint w/ TransferFee -> mint -> transfer -> assert the fee is withheld.
 * No network, no faucet. Run:  npx tsx 02-transfer-fee.bankrun.ts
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
  unpackAccount,
  getTransferFeeAmount,
} from '@solana/spl-token';

const DECIMALS = 9;
const FEE_BP = 100; // 1%
const MAX_FEE = BigInt(100) * BigInt(10 ** DECIMALS); // fee cap: 100 tokens
const unit = (n: number) => BigInt(n) * BigInt(10 ** DECIMALS);
const ui = (raw: bigint) => Number(raw) / 10 ** DECIMALS;

let passed = 0;
function check(cond: boolean, msg: string) {
  if (cond) {
    passed++;
    console.log('  PASS:', msg);
  } else {
    console.error('  FAIL:', msg);
    process.exit(1);
  }
}

async function main() {
  const ctx = await start([], []);
  const client = ctx.banksClient;
  const payer = ctx.payer;
  console.log('bankrun up. payer:', payer.publicKey.toBase58(), '\n');

  const send = async (ixs: any[], signers: Keypair[]) => {
    const tx = new Transaction();
    tx.recentBlockhash = (await client.getLatestBlockhash())![0];
    tx.feePayer = payer.publicKey;
    tx.add(...ixs);
    tx.sign(...signers);
    return client.processTransaction(tx);
  };

  // 1) Create the mint with the TransferFee extension.
  const mintKp = Keypair.generate();
  const mint = mintKp.publicKey;
  const mintLen = getMintLen([ExtensionType.TransferFeeConfig]);
  const lamports = Number((await client.getRent()).minimumBalance(BigInt(mintLen)));
  await send(
    [
      SystemProgram.createAccount({
        fromPubkey: payer.publicKey,
        newAccountPubkey: mint,
        space: mintLen,
        lamports,
        programId: TOKEN_2022_PROGRAM_ID,
      }),
      createInitializeTransferFeeConfigInstruction(mint, payer.publicKey, payer.publicKey, FEE_BP, MAX_FEE, TOKEN_2022_PROGRAM_ID),
      createInitializeMintInstruction(mint, DECIMALS, payer.publicKey, null, TOKEN_2022_PROGRAM_ID),
    ],
    [payer, mintKp],
  );
  console.log('mint:', mint.toBase58());
  check(!!(await client.getAccount(mint)), 'mint account exists');

  // 2) Source ATA + mint 1000 tokens to it.
  const sourceAta = getAssociatedTokenAddressSync(mint, payer.publicKey, false, TOKEN_2022_PROGRAM_ID);
  await send([createAssociatedTokenAccountInstruction(payer.publicKey, sourceAta, payer.publicKey, mint, TOKEN_2022_PROGRAM_ID)], [payer]);
  await send([createMintToInstruction(mint, sourceAta, payer.publicKey, unit(1000), [], TOKEN_2022_PROGRAM_ID)], [payer]);
  console.log('minted 1000 to source');

  // 3) Dest ATA + transfer 100, fee withheld on dest.
  const destOwner = Keypair.generate();
  const destAta = getAssociatedTokenAddressSync(mint, destOwner.publicKey, false, TOKEN_2022_PROGRAM_ID);
  await send([createAssociatedTokenAccountInstruction(payer.publicKey, destAta, destOwner.publicKey, mint, TOKEN_2022_PROGRAM_ID)], [payer]);

  const amount = unit(100);
  const rawFee = (amount * BigInt(FEE_BP)) / BigInt(10_000);
  const fee = rawFee > MAX_FEE ? MAX_FEE : rawFee;
  await send([createTransferCheckedWithFeeInstruction(sourceAta, mint, destAta, payer.publicKey, amount, DECIMALS, fee, [], TOKEN_2022_PROGRAM_ID)], [payer]);
  console.log('transferred 100, expected fee', ui(fee), '\n');

  // 4) Read on-chain state and assert.
  const raw = await client.getAccount(destAta);
  const ownerPk = raw!.owner instanceof PublicKey ? raw!.owner : new PublicKey(raw!.owner);
  const accInfo = { data: Buffer.from(raw!.data), owner: ownerPk, lamports: Number(raw!.lamports), executable: raw!.executable, rentEpoch: 0 } as any;
  const acc = unpackAccount(destAta, accInfo, TOKEN_2022_PROGRAM_ID);
  const withheld = getTransferFeeAmount(acc);

  console.log('dest received:', ui(acc.amount), '| withheld:', withheld ? ui(withheld.withheldAmount) : 0);
  check(acc.amount === amount - fee, `destination credited amount - fee (${ui(amount - fee)})`);
  check(!!withheld && withheld.withheldAmount === fee, `fee of ${ui(fee)} withheld on destination`);

  console.log(`\nALL ${passed} CHECKS PASSED`);
}

main().catch((e) => {
  console.error('ERROR', e);
  process.exit(1);
});
