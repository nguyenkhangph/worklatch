#!/usr/bin/env bash
# Runs one real WorkLatch job on testnet and prints the full transaction chain:
#   origin tx (dest chain)  ->  Lasna react() tx  ->  destination callback tx
# plus the matching rnk_getCallBackLogs entry.
#
#   BRANCH=silent  ./scripts/demo.sh   # client says nothing, Reactive pays after REVIEW seconds (default)
#   BRANCH=approve ./scripts/demo.sh   # client approves, Reactive pays right away
#   BRANCH=refund  ./scripts/demo.sh   # freelancer never submits, Reactive refunds the client
#   BRANCH=dispute ./scripts/demo.sh   # client disputes, nothing is auto-paid; then both agree a 50/50 split
#   BRANCH=revision ./scripts/demo.sh  # client asks for changes, freelancer resubmits, Reactive pays on silence
#
# v3, paid in USDC instead of ETH (amount in token units, 1000000 = 1 USDC):
#   TOKEN=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 AMOUNT=1000000 ENV_FILE=.env.mainnet ./scripts/demo.sh
set -euo pipefail
cd "$(dirname "$0")/.."
ENV_FILE=${ENV_FILE:-.env}
set -a; source "$ENV_FILE"; set +a
TOKEN=${TOKEN:-}
REACTIVE_CHAIN_ID=$(cast chain-id --rpc-url "$LASNA_RPC")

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
    | jq -c 'if type=="array" then . else [] end' || echo '[]'   # rate-limited RPC: retry on the next poll
}

LASNA_FROM=$(cast block-number --rpc-url "$LASNA_RPC")
DEST_FROM=$(cast block-number --rpc-url "$DEST_RPC")

[ "$BRANCH" = refund ] && DELIVER=${DELIVER_REFUND:-60}
if [ -n "$TOKEN" ]; then
  say "Freelancer creates job (deliver ${DELIVER}s, review ${REVIEW}s, $AMOUNT units of token $TOKEN)"
  R=$(cast send "$ESCROW_ADDRESS" "createJobWithToken(address,address,uint256,uint64,uint64,string)" \
    "$CLIENT" "$TOKEN" "$AMOUNT" "$DELIVER" "$REVIEW" "WorkLatch demo: logo in SVG + PNG, paid in USDC" \
    --rpc-url "$DEST_RPC" --private-key "$PRIVATE_KEY" --json)
else
  say "Freelancer creates job (deliver ${DELIVER}s, review ${REVIEW}s, $AMOUNT)"
  R=$(cast send "$ESCROW_ADDRESS" "createJob(address,uint256,uint64,uint64,string)" \
    "$CLIENT" "$(cast to-wei ${AMOUNT%ether})" "$DELIVER" "$REVIEW" "WorkLatch demo: logo in SVG + PNG" \
    --rpc-url "$DEST_RPC" --private-key "$PRIVATE_KEY" --json)
fi
JOB_HEX=$(echo "$R" | jq -r '.logs[-1].topics[1]')
JOB=$(cast to-dec "$JOB_HEX")
echo "job #$JOB  create tx $(echo "$R" | txh)"

say "Client funds it (the only thing the client must do)"
if [ -n "$TOKEN" ]; then
  APPROVE_TOKEN_TX=$(cast send "$TOKEN" "approve(address,uint256)" "$ESCROW_ADDRESS" "$AMOUNT" \
    --rpc-url "$DEST_RPC" --private-key "$CLIENT_PRIVATE_KEY" --json | txh)
  echo "token approve tx $APPROVE_TOKEN_TX"
  FUND_TX=$(cast send "$ESCROW_ADDRESS" "fund(uint256)" "$JOB" \
    --rpc-url "$DEST_RPC" --private-key "$CLIENT_PRIVATE_KEY" --json | txh)
else
  FUND_TX=$(cast send "$ESCROW_ADDRESS" "fund(uint256)" "$JOB" --value "$AMOUNT" \
    --rpc-url "$DEST_RPC" --private-key "$CLIENT_PRIVATE_KEY" --json | txh)
fi
echo "fund tx $FUND_TX"
ORIGIN_TX=$FUND_TX

if [ "$BRANCH" != refund ]; then
  say "Freelancer submits the deliverable hash"
  HASH=$(cast keccak "logo-final.svg contents")
  ORIGIN_TX=$(cast send "$ESCROW_ADDRESS" "submit(uint256,bytes32,string)" "$JOB" "$HASH" "ipfs://demo-logo" \
    --rpc-url "$DEST_RPC" --private-key "$PRIVATE_KEY" --json | txh)
  echo "submit tx $ORIGIN_TX  workHash $HASH"
fi
REVISION_TX=""
if [ "$BRANCH" = revision ]; then
  say "Client asks for changes instead of disputing (delivery clock restarts)"
  REVISION_TX=$(cast send "$ESCROW_ADDRESS" "requestRevision(uint256,string)" "$JOB" "please add a dark version" \
    --rpc-url "$DEST_RPC" --private-key "$CLIENT_PRIVATE_KEY" --json | txh)
  echo "requestRevision tx $REVISION_TX"
  sleep 15
  say "Freelancer resubmits"
  HASH=$(cast keccak "logo-final-v2.svg contents")
  ORIGIN_TX=$(cast send "$ESCROW_ADDRESS" "submit(uint256,bytes32,string)" "$JOB" "$HASH" "ipfs://demo-logo-v2" \
    --rpc-url "$DEST_RPC" --private-key "$PRIVATE_KEY" --json | txh)
  echo "resubmit tx $ORIGIN_TX"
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
  ST=$(cast call "$ESCROW_ADDRESS" "getJob(uint256)((address,address,uint256,uint64,uint64,uint64,uint64,uint8,bytes32,bytes32))" "$JOB" --rpc-url "$DEST_RPC" | tr -d '()' | awk -F', ' '{print $8}')
  echo "status after the review window: $ST (5 = Disputed). Funds locked, Reactive paid nothing."
  [ "$ST" = 5 ] || { echo "Unexpected status"; exit 1; }
  RELEASED=$(getlogs "$DEST_RPC" "$ESCROW_ADDRESS" "$DEST_FROM" "JobReleased(uint256,address,uint256,uint256,uint8)" "$JOB_HEX" | jq length)
  echo "JobReleased events for this job: $RELEASED"
  SETTLE_TX=""
  if [ "${DISPUTE_SETTLE:-split}" = split ]; then
    say "No arbiter: the freelancer offers 50/50, the client accepts"
    PROPOSE_TX=$(cast send "$ESCROW_ADDRESS" "proposeSplit(uint256,uint16)" "$JOB" 5000 \
      --rpc-url "$DEST_RPC" --private-key "$PRIVATE_KEY" --json | txh)
    echo "proposeSplit tx $PROPOSE_TX"
    SETTLE_TX=$(cast send "$ESCROW_ADDRESS" "acceptSplit(uint256,uint16)" "$JOB" 5000 \
      --rpc-url "$DEST_RPC" --private-key "$CLIENT_PRIVATE_KEY" --json | txh)
    echo "acceptSplit tx $SETTLE_TX"
  fi
  if [ "${DISPUTE_SETTLE:-split}" = freelancer ]; then
    say "Freelancer concedes: refundDisputed (client gets the money back, no arbiter needed)"
    SETTLE_TX=$(cast send "$ESCROW_ADDRESS" "refundDisputed(uint256)" "$JOB" \
      --rpc-url "$DEST_RPC" --private-key "$PRIVATE_KEY" --json | txh)
    echo "refundDisputed tx $SETTLE_TX"
  fi
  if [ -n "${PROOF_OUT:-}" ]; then
    printf '| dispute | %s | dispute `%s` | none: %s JobReleased after review window (status 5) | %s | %s |\n' \
      "$JOB" "$ORIGIN_TX" "$RELEASED" "${SETTLE_TX:+settled \`$SETTLE_TX\`}" "-" >> "$PROOF_OUT"
  fi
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

say "Verify with rnk_getCallBackLogs at Reactive block $REACT_BLOCK"
curl -s "$LASNA_RPC" -H 'content-type: application/json' \
  -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"rnk_getCallBackLogs\",\"params\":[$REACT_BLOCK]}" | jq '.result'

say "Transaction chain for job #$JOB ($BRANCH)"
printf '| step | chain | tx |\n|---|---|---|\n'
printf '| origin | %s | %s |\n' "$DEST_CHAIN_ID" "$ORIGIN_TX"
printf '| react() + requestCallbackV_1_0 | %s | %s |\n' "$REACTIVE_CHAIN_ID" "$REACT_TX"
printf '| destination callback | %s | %s |\n' "$DEST_CHAIN_ID" "$CB_TX"

O_BLK=$(cast receipt "$ORIGIN_TX" blockNumber --rpc-url "$DEST_RPC")
C_BLK=$(cast receipt "$CB_TX" blockNumber --rpc-url "$DEST_RPC")
O_TS=$(cast block "$O_BLK" -f timestamp --rpc-url "$DEST_RPC"); C_TS=$(cast block "$C_BLK" -f timestamp --rpc-url "$DEST_RPC")
case $BRANCH in refund) DUE_NOTE="after fund (incl. ${DELIVER}s deliver window)";; approve) DUE_NOTE="after approve";; revision) DUE_NOTE="after resubmit (incl. ${REVIEW}s review window); revision \`$REVISION_TX\`";; *) DUE_NOTE="after submit (incl. ${REVIEW}s review window)";; esac
echo "origin -> callback: $((C_TS - O_TS)) s ($DUE_NOTE)"
if [ -n "${PROOF_OUT:-}" ]; then
  printf '| %s | %s | `%s` | `%s` | `%s` | %s s %s |\n' "$BRANCH" "$JOB" "$ORIGIN_TX" "$REACT_TX" "$CB_TX" "$((C_TS - O_TS))" "$DUE_NOTE" >> "$PROOF_OUT"
fi
