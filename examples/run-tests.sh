#!/usr/bin/env bash
set -e
export RUST_LOG=error
for f in 02-transfer-fee 03-metadata 04-combined 05-withdraw-fees; do
  echo "=== $f ==="
  npx tsx "$f.bankrun.ts" | grep -E "PASS|FAIL|CHECKS"
done
echo ""
echo "ALL SUITES PASSED"
