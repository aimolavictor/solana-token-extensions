# Extensions reference

Each extension, what it does, whether you can change it later, and where it bites. Mint extensions are set on the mint and affect all holders. Account extensions are set on a token account.

Mutability column: **fixed at creation** means you choose it when the mint is made and can never change or remove it. **authority-controlled** means a named authority can update it later.

## Mint extensions

### TransferFeeConfig
A basis-point fee withheld on every transfer.
- Mutability: authority-controlled. The fee config authority can change the rate; a fee already withheld cannot be undone.
- Use: creator fees, protocol fees.
- Watch: transfers must use `transferCheckedWithFee`. Fees withhold on the recipient, then you harvest to the mint and withdraw. Some DEXs and CEXs will not list a fee token, so check first.

### MetadataPointer + TokenMetadata
Name, symbol, URI, and custom key-value fields stored in the mint itself, no Metaplex.
- Mutability: authority-controlled. The update authority can change fields or set it to null to freeze.
- Use: any token that needs a name and image without a separate metadata account.
- Watch: the metadata is variable-length. Size the account for the pointer and fund rent for the metadata bytes; the init appends them via realloc.

### InterestBearingConfig
Displays a continuously compounding interest rate by scaling the UI amount.
- Mutability: authority-controlled rate.
- Use: tokens that should show yield in wallets.
- Watch: cosmetic only. No new tokens are minted. The raw amount does not change.

### TransferHook
Calls a program you specify on every transfer (allowlists, royalties enforced on-chain, KYC gates).
- Mutability: authority-controlled hook program.
- Use: when transfers must run custom logic.
- Watch: high integration cost and the weakest venue support of any extension. Many wallets and DEXs do not support hook tokens. The hook program must implement the transfer-hook interface.

### NonTransferable
Soulbound. The token cannot move after it is minted to an account.
- Mutability: **fixed at creation.**
- Use: badges, credentials, non-tradeable receipts.
- Watch: permanent. There is no path to make it transferable later.

### DefaultAccountState
New token accounts for this mint start frozen until an authority thaws them.
- Mutability: authority-controlled state.
- Use: gated distribution, allowlist-on-receive.
- Watch: every recipient needs a thaw before they can use the token, which is operational overhead.

### PermanentDelegate
A single authority that can transfer or burn from any account of this mint.
- Mutability: **fixed at creation.**
- Use: regulated assets that need clawback, recoverable tokens.
- Watch: a strong centralization signal. Holders can be drained by the delegate. Many users and venues will avoid it. Use only when the use case truly requires it.

### MintCloseAuthority
Allows the mint account to be closed and its rent reclaimed once supply is zero.
- Mutability: authority-controlled.
- Use: cleanup of temporary or test mints.

### ConfidentialTransfer
Hides balances and transfer amounts using zero-knowledge proofs.
- Mutability: configured at creation, with per-account opt-in.
- Use: privacy-preserving transfers.
- Watch: heavy, complex, and limited venue support. Only reach for it when privacy is a hard requirement.

## Account extensions

### ImmutableOwner
The owner of the token account can never change.
- Note: Associated Token Accounts on Token-2022 get this automatically. It prevents an owner-reassignment attack.

### MemoTransfer
Requires an attached memo on incoming transfers to the account.
- Use: exchanges and services that need a memo to credit deposits.

### CpiGuard
Blocks certain actions when invoked via CPI, to protect against malicious programs.
- Use: extra safety on accounts that interact with unknown programs.

## Quick chooser

| If the user wants... | Reach for | Permanent? |
|---|---|---|
| A fee on transfers | TransferFeeConfig | no |
| A name and image, no Metaplex | MetadataPointer + TokenMetadata | no |
| Visible yield | InterestBearingConfig | no |
| On-transfer logic | TransferHook | no, but high cost |
| Soulbound token | NonTransferable | yes |
| Gated, frozen-by-default | DefaultAccountState | no |
| Clawback control | PermanentDelegate | yes |
| Private balances | ConfidentialTransfer | partly |
