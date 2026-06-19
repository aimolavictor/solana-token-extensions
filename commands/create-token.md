---
description: "Scaffold a Token-2022 mint with chosen extensions and a verifying test"
---

Scaffold a Token-2022 mint and prove it works. Follow the patterns in [../skill/recipes.md](../skill/recipes.md), which mirror the tested examples in `examples/`.

## Steps

1. **Confirm the spec.** Which extensions, decimals, authorities. If the user has not decided, route to the token-architect agent first. Check that the target venues support the chosen extensions.

2. **Write the create script.** In one transaction, in this order:
   - `SystemProgram.createAccount` sized with `getMintLen([...fixed extensions])`, funded with rent for `mintLen + metadataLen` if metadata is included.
   - every `Initialize*` extension instruction, all before the mint init.
   - `createInitializeMintInstruction`.
   - the metadata `createInitializeInstruction` last, if using on-chain metadata.
   - Pass `TOKEN_2022_PROGRAM_ID` to every instruction.

3. **Write a test that reads it back.** Use solana-bankrun (web3.js v1) or litesvm (v2). After creating, unpack the mint and assert each extension is what the spec said: `getTransferFeeConfig`, metadata via `getExtensionData` + `unpack`, and so on. Mint and transfer once to confirm runtime behavior (use `transferCheckedWithFee` on a fee mint).

4. **Run it.** `cd examples && npm test`, or `npx tsx <file>`. If it fails twice on the same issue, stop and read the program error.

## Checklist
- [ ] `TOKEN_2022_PROGRAM_ID` on every instruction, ATA, and unpacker
- [ ] account sized correctly (fixed in `getMintLen`, metadata in rent)
- [ ] extension inits before `InitializeMint`, metadata init after
- [ ] state read back and asserted in a test
- [ ] fee mints transfer with `transferCheckedWithFee`
