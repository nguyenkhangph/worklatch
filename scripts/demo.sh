#!/usr/bin/env bash
# Runs one real WorkLatch job on testnet and prints the full transaction chain:
#   origin tx (dest chain)  ->  Lasna react() tx  ->  destination callback tx
# plus the matching rnk_getCallBackLogs entry.
#
#   BRANCH=silent  ./scripts/demo.sh   # client says nothing, Reactive pays after REVIEW seconds (default)
#   BRANCH=approve ./scripts/demo.sh   # client approves, Reactive pays right away
#   BRANCH=refund  ./scripts/demo.sh   # freelancer never submits, Reactive refunds the client
#   BRANCH=dispute ./scripts/demo.sh   # client disputes, nothing is paid (funds stay locked)
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; source .env; set +a

BRANCH=${BRANCH:-silent}
AMOUNT=${AMOUNT:-0.001ether}
DELIVER=${DELIVER:-120}   # seconds the freelancer has after funding
REVIEW=${REVIEW:-60}      # seconds the client has after submission
TIMEOUT=${TIMEOUT:-420}
CLIENT=$(cast wallet address --private-key "$CLIENT_PRIVATE_KEY")
EVENTSIG_REQ="CallbackRequested(uint256,uint8,uint8,uint256,uint256)"

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
txh() { jq -r .transactionHash; }
# getlogs <rpc> <address> <fromBlockDec> <eventSig> <topic1>  -> JSON array of logs
getlogs() {
  local t0; t0=$(cast keccak "$4")
  cast rpc --rpc-url "$1" eth_getLogs \
    "{\"address\":\"$2\",\"fromBlock\":\"$(printf '0x%x' "$3")\",\"toBlock\":\"latest\",\"topics\":[\"$t0\",\"$5\"]}" 2>/dev/null \
    | jq -c 'if type=="array" then . else [] end'
}

LASNA_FROM=$(cast block-number --rpc-url "$LASNA_RPC")
DEST_FROM=$(cast block-number --rpc-url "$DEST_RPC")

[ "$BRANCH" = refund ] && DELIVER=${DELIVER_REFUND:-60}
say "Freelancer creates job (deliver ${DELIVER}s, review ${REVIEW}s, $AMOUNT)"
R=$(cast send "$ESCROW_ADDRESS" "createJob(address,uint256,uint64,uint64,string)" \
  "$CLIENT" "$(cast to-wei ${AMOUNT%ether})" "$DELIVER" "$REVIEW" "WorkLatch demo: logo in SVG + PNG" \
  --rpc-url "$DEST_RPC" --private-key "$PRIVATE_KEY" --json)
JOB_HEX=$(echo "$R" | jq -r '.logs[0].topics[1]')
JOB=$(cast to-dec "$JOB_HEX")
echo "job #$JOB  create tx $(echo "$R" | txh)"

say "Client funds it (the only thing the client must do)"
FUND_TX=$(cast send "$ESCROW_ADDRESS" "fund(uint256)" "$JOB" --value "$AMOUNT" \
  --rpc-url "$DEST_RPC" --private-key "$CLIENT_PRIVATE_KEY" --json | txh)
echo "fund tx $FUND_TX"
ORIGIN_TX=$FUND_TX

if [ "$BRANCH" != refund ]; then
  say "Freelancer submits the deliverable hash"
  HASH=$(cast keccak "logo-final.svg contents")
  ORIGIN_TX=$(cast send "$ESCROW_ADDRESS" "submit(uint256,bytes32,string)" "$JOB" "$HASH" "ipfs://demo-logo" \
    --rpc-url "$DEST_RPC" --private-key "$PRIVATE_KEY" --json | txh)
  echo "submit tx $ORIGIN_TX  workHash $HASH"
fi
if [ "$BRANCH" = approve ]; then
  say "Client approves"
  ORIGIN_TX=$(cast send "$ESCROW_ADDRESS" "approve(uint256)" "$JOB" \
    --rpc-url "$DEST_RPC" --private-key "$CLIENT_PRIVATE_KEY" --json | txh)
  echo "approve tx $ORIGIN_TX"
fi
if [ "$BRANCH" = dispute ]; then
  say "Client disputes"
  ORIGIN_TX=$(cast send "$ESCROW_ADDRESS" "dispute(uint256,string)" "$JOB" "colors are wrong" \
    --rpc-url "$DEST_RPC" --private-key "$CLIENT_PRIVATE_KEY" --json | txh)
  echo "dispute tx $ORIGIN_TX. Waiting past the review window to show nothing is paid..."
  sleep $((REVIEW + 30))
  cast call "$ESCROW_ADDRESS" "getJob(uint256)((address,address,uint256,uint64,uint64,uint64,uint64,uint8,bytes32,bytes32))" "$JOB" --rpc-url "$DEST_RPC"
  echo "status 5 = Disputed: funds locked, no auto-pay."
  exit 0
fi

say "Now nobody does anything. Waiting for Reactive (timeout ${TIMEOUT}s)..."
case $BRANCH in refund) SETTLE_SIG="JobRefunded(uint256,address,uint256,bool)";; *) SETTLE_SIG="JobReleased(uint256,address,uint256,uint256,uint8)";; esac
START=$(date +%s); CB_TX=""
while [ -z "$CB_TX" ]; do
  sleep 5
  CB_TX=$(getlogs "$DEST_RPC" "$ESCROW_ADDRESS" "$DEST_FROM" "$SETTLE_SIG" "$JOB_HEX" | jq -r '.[0].transactionHash // empty')
  printf '.'
  [ $(( $(date +%s) - START )) -gt "$TIMEOUT" ] && { echo; echo "Timed out. Check debt on both sides."; exit 1; }
done
echo

REQ=$(getlogs "$LASNA_RPC" "$REACTIVE_ADDRESS" "$LASNA_FROM" "$EVENTSIG_REQ" "$JOB_HEX" | jq '.[-1]')
REACT_TX=$(echo "$REQ" | jq -r .transactionHash)
REACT_BLOCK=$(cast to-dec "$(echo "$REQ" | jq -r .blockNumber)")

say "Verify with rnk_getCallBackLogs at Lasna block $REACT_BLOCK"
curl -s "$LASNA_RPC" -H 'content-type: application/json' \
  -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"rnk_getCallBackLogs\",\"params\":[$REACT_BLOCK]}" | jq '.result'

say "Transaction chain for job #$JOB ($BRANCH)"
printf '| step | chain | tx |\n|---|---|---|\n'
printf '| origin | %s | %s |\n' "$DEST_CHAIN_ID" "$ORIGIN_TX"
printf '| react() + requestCallbackV_1_0 | 5318007 | %s |\n' "$REACT_TX"
printf '| destination callback | %s | %s |\n' "$DEST_CHAIN_ID" "$CB_TX"
