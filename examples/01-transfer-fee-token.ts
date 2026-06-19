/**
 * Token-2022 / Token Extensions: Transfer Fee
 *
 * Creates a mint with the TransferFee extension, mints tokens, transfers them,
 * and reads the fee that the program withholds on the recipient's account.
 *
 * Tested on devnet. Run:  npx tsx 01-transfer-fee-token.ts
 */
import {
  Connection,
  Keypair,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
  clusterApiUrl,
  LAMPORTS_PER_SOL,
  PublicKey,
} from '@solana/web3.js';
import {
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  getMintLen,
  createInitializeTransferFeeConfigInstruction,
  createInitializeMintInstruction,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  transferCheckedWithFee,
  getAccount,
  getTransferFeeAmount,
} from '@solana/spl-token';

const DECIMALS = 9;
const FEE_BASIS_POINTS = 100; // 1% (100 / 10_000)
const MAX_FEE = BigInt(100) * BigInt(10 ** DECIMALS); // cap the fee at 100 tokens

const ui = (raw: bigint) => Number(raw) / 10 ** DECIMALS;

async function fundFromFaucet(connection: Connection, pubkey: PublicKey, sol = 2): Promise<number> {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const sig = await connection.requestAirdrop(pubkey, sol * LAMPORTS_PER_SOL);
      const bh = await connection.getLatestBlockhash();
      await connection.confirmTransaction({ signature: sig, ...bh }, 'confirmed');
      const balance = await connection.getBalance(pubkey);
      if (balance > 0) return balance;
    } catch {
      await new Promise((r) => setTimeout(r, 2500));
    }
  }
  throw new Error('Devnet airdrop failed after 5 attempts (faucet is rate-limited). Try again or fund the payer manually.');
}

async function main() {
  const connection = new Connection(clusterApiUrl('devnet'), 'confirmed');
  const payer = Keypair.generate();
  console.log('payer  :', payer.publicKey.toBase58());

  console.log('funding payer from devnet faucet...');
  const balance = await fundFromFaucet(connection, payer.publicKey, 2);
  console.log('balance:', balance / LAMPORTS_PER_SOL, 'SOL\n');

  // 1) Size and create the mint account with room for the TransferFee extension.
  const mintKeypair = Keypair.generate();
  const mint = mintKeypair.publicKey;
  const mintLen = getMintLen([ExtensionType.TransferFeeConfig]);
  const lamports = await connection.getMinimumBalanceForRentExemption(mintLen);

  // 2) In ONE transaction: create the account, init the fee config, then init the mint.
  //    Order matters: extension inits must come BEFORE InitializeMint.
  const createTx = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: mint,
      space: mintLen,
      lamports,
      programId: TOKEN_2022_PROGRAM_ID,
    }),
    createInitializeTransferFeeConfigInstruction(
      mint,
      payer.publicKey, // transfer fee config authority (can change the fee later)
      payer.publicKey, // withdraw withheld authority (can collect the fees)
      FEE_BASIS_POINTS,
      MAX_FEE,
      TOKEN_2022_PROGRAM_ID,
    ),
    createInitializeMintInstruction(mint, DECIMALS, payer.publicKey, null, TOKEN_2022_PROGRAM_ID),
  );
  const createSig = await sendAndConfirmTransaction(connection, createTx, [payer, mintKeypair]);
  console.log('mint created:', mint.toBase58());
  console.log('  tx:', createSig);

  // 3) Create source + destination token accounts (note: must pass TOKEN_2022_PROGRAM_ID).
  const source = await getOrCreateAssociatedTokenAccount(
    connection, payer, mint, payer.publicKey, false, 'confirmed', {}, TOKEN_2022_PROGRAM_ID,
  );
  const destinationOwner = Keypair.generate();
  const destination = await getOrCreateAssociatedTokenAccount(
    connection, payer, mint, destinationOwner.publicKey, false, 'confirmed', {}, TOKEN_2022_PROGRAM_ID,
  );

  // 4) Mint 1000 tokens to the source account.
  const mintAmount = BigInt(1000) * BigInt(10 ** DECIMALS);
  await mintTo(connection, payer, mint, source.address, payer, mintAmount, [], {}, TOKEN_2022_PROGRAM_ID);
  console.log('\nminted', ui(mintAmount), 'tokens to source');

  // 5) Transfer 100 tokens. The fee is computed and withheld on the destination account.
  const transferAmount = BigInt(100) * BigInt(10 ** DECIMALS);
  const rawFee = (transferAmount * BigInt(FEE_BASIS_POINTS)) / BigInt(10_000);
  const fee = rawFee > MAX_FEE ? MAX_FEE : rawFee;
  const transferSig = await transferCheckedWithFee(
    connection, payer, source.address, mint, destination.address, payer,
    transferAmount, DECIMALS, fee, [], {}, TOKEN_2022_PROGRAM_ID,
  );
  console.log('transferred', ui(transferAmount), 'tokens (expected fee', ui(fee) + ')');
  console.log('  tx:', transferSig);

  // 6) Read the result on-chain: what the recipient got, and what the fee withheld.
  const destAccount = await getAccount(connection, destination.address, 'confirmed', TOKEN_2022_PROGRAM_ID);
  const withheld = getTransferFeeAmount(destAccount);
  console.log('\n--- on-chain result ---');
  console.log('destination received :', ui(destAccount.amount), 'tokens');
  console.log('fee withheld on dest :', withheld ? ui(withheld.withheldAmount) : 0, 'tokens');
  console.log('\nDONE. Inspect the mint on the explorer (devnet):');
  console.log('https://explorer.solana.com/address/' + mint.toBase58() + '?cluster=devnet');
}

main().catch((err) => {
  console.error('ERROR:', err);
  process.exit(1);
});
