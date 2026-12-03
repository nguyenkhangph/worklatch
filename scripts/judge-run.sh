#!/usr/bin/env bash
# Runs every branch on testnet (silent, approve, refund, dispute + split, revision, two
# jobs at once), then verifies both contracts.
# Writes a markdown table to proof/branches.md. Takes about 15 minutes.
#
#   ./scripts/judge-run.sh            # everything
#   SKIP_VERIFY=1 ./scripts/judge-run.sh
set -uo pipefail
cd "$(dirname "$0")/.."
set -a; source .env; set +a
mkdir -p proof
export PROOF_OUT=${PROOF_OUT:-proof/branches.md}
CLIENT=$(cast wallet address --private-key "$CLIENT_PRIVATE_KEY")
ME=$(cast wallet address --private-key "$PRIVATE_KEY")
say() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }

say "Preflight"
echo "freelancer $ME  $(cast balance "$ME" --ether --rpc-url "$DEST_RPC") ETH"
echo "client     $CLIENT  $(cast balance "$CLIENT" --ether --rpc-url "$DEST_RPC") ETH"
echo "escrow debt $(cast call "$ESCROW_ADDRESS" 'debt()(uint256)' --rpc-url "$DEST_RPC")  reactive lREACT $(cast balance "$REACTIVE_ADDRESS" --ether --rpc-url "$LASNA_RPC")"
CB=$(cast balance "$CLIENT" --rpc-url "$DEST_RPC")
MIN=${MIN_CLIENT_WEI:-2500000000000000}
[ "$CB" -lt "$MIN" ] && { echo "Client needs at least $(cast from-wei $MIN) ETH on Sepolia"; exit 1; }
RDEBT=$(cast call 0x8888888888888888888888888888888888888888 "debt(address)(uint256)" "$REACTIVE_ADDRESS" --rpc-url "$LASNA_RPC" | awk '{print $1}')
[ "$RDEBT" != 0 ] && { echo "Reactive contract has debt $RDEBT: it is paused. depositTo() it first."; exit 1; }

{
  echo "# Testnet runs ($(date -u +%Y-%m-%dT%H:%MZ))"
  echo
  echo "Escrow (Sepolia 11155111) \`$ESCROW_ADDRESS\` · Reactive (Lasna 5318007) \`$REACTIVE_ADDRESS\`"
  echo
  echo "| branch | job | origin tx (Sepolia) | react tx (Lasna) | callback tx (Sepolia) | origin to callback |"
  echo "|---|---|---|---|---|---|"
} > "$PROOF_OUT"

FAILED=()
export AMOUNT=${AMOUNT:-0.0005ether}
for b in ${BRANCHES:-silent approve refund dispute revision}; do
  say "Branch: $b"
  BRANCH=$b ./scripts/demo.sh || FAILED+=("$b")
done

if [ -z "${SKIP_PARALLEL:-}" ]; then
say "Two jobs at once: both miss the deadline, Cron refunds both"
AMT=$(cast to-wei ${AMOUNT%ether})
DEST_FROM=$(cast block-number --rpc-url "$DEST_RPC")
JOBS=()
for i in 1 2; do
  R=$(cast send "$ESCROW_ADDRESS" "createJob(address,uint256,uint64,uint64,string)" "$CLIENT" "$AMT" 60 60 "WorkLatch parallel demo $i" \
      --rpc-url "$DEST_RPC" --private-key "$PRIVATE_KEY" --json)
  J=$(cast to-dec "$(echo "$R" | jq -r '.logs[0].topics[1]')"); JOBS+=("$J")
  cast send "$ESCROW_ADDRESS" "fund(uint256)" "$J" --value "$AMT" --rpc-url "$DEST_RPC" --private-key "$CLIENT_PRIVATE_KEY" --json >/dev/null
  echo "job #$J funded"
done
T0=$(cast keccak "JobRefunded(uint256,address,uint256,bool)")
START=$(date +%s); declare -A CBT=(); DONE=0
while [ $DONE -lt 2 ] && [ $(( $(date +%s) - START )) -lt 480 ]; do
  sleep 6; printf '.'
  for J in "${JOBS[@]}"; do
    [ -n "${CBT[$J]:-}" ] && continue
    H=$(cast to-uint256 "$J")
    T=$(cast rpc --rpc-url "$DEST_RPC" eth_getLogs "{\"address\":\"$ESCROW_ADDRESS\",\"fromBlock\":\"$(printf '0x%x' "$DEST_FROM")\",\"toBlock\":\"latest\",\"topics\":[\"$T0\",\"$H\"]}" 2>/dev/null | jq -r '.[0].transactionHash // empty')
    [ -n "$T" ] && { CBT[$J]=$T; DONE=$((DONE+1)); }
  done
done
echo
for J in "${JOBS[@]}"; do
  echo "job #$J refund tx ${CBT[$J]:-TIMEOUT}"
  printf '| parallel refund | %s | fund | (see Reactscan) | `%s` | refunded by Cron |\n' "$J" "${CBT[$J]:-timeout}" >> "$PROOF_OUT"
done
[ $DONE -lt 2 ] && FAILED+=("parallel")
fi

if [ -z "${SKIP_VERIFY:-}" ]; then
  say "Verify source code (Sourcify for both, Blockscout for Sepolia)"
  cd contracts
  forge verify-contract --verifier sourcify --chain-id 11155111 "$ESCROW_ADDRESS" src/WorkLatchEscrow.sol:WorkLatchEscrow || FAILED+=("verify-escrow-sourcify")
  forge verify-contract --verifier blockscout --verifier-url https://eth-sepolia.blockscout.com/api/ \
    --rpc-url "$DEST_RPC" --guess-constructor-args "$ESCROW_ADDRESS" src/WorkLatchEscrow.sol:WorkLatchEscrow || FAILED+=("verify-escrow-blockscout")
  forge verify-contract --verifier sourcify --chain-id 5318007 "$REACTIVE_ADDRESS" src/WorkLatchReactive.sol:WorkLatchReactive || FAILED+=("verify-reactive-sourcify")
  cd ..
fi

say "Done"
cat "$PROOF_OUT"
echo
echo "client balance now $(cast balance "$CLIENT" --ether --rpc-url "$DEST_RPC") ETH"
[ ${#FAILED[@]} -gt 0 ] && echo "FAILED: ${FAILED[*]}" || echo "All steps OK"
