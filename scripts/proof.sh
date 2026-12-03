#!/usr/bin/env bash
# Prints the transaction chain for an existing job without creating a new one.
#   ./scripts/proof.sh <jobId> [lookbackBlocksDest] [lookbackBlocksLasna]
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; source .env; set +a
JOB=${1:?usage: proof.sh <jobId>}
BACK_D=${2:-5000}; BACK_R=${3:-20000}
JOB_HEX=$(cast to-uint256 "$JOB")

getlogs() { # rpc address fromDec eventSig  -> array (topic1 = job)
  local t0; t0=$(cast keccak "$4")
  cast rpc --rpc-url "$1" eth_getLogs \
    "{\"address\":\"$2\",\"fromBlock\":\"$(printf '0x%x' "$3")\",\"toBlock\":\"latest\",\"topics\":[\"$t0\",\"$JOB_HEX\"]}" 2>/dev/null \
    | jq -c 'if type=="array" then . else [] end'
}
DH=$(cast block-number --rpc-url "$DEST_RPC"); RH=$(cast block-number --rpc-url "$LASNA_RPC")
DF=$(( DH > BACK_D ? DH - BACK_D : 0 )); RF=$(( RH > BACK_R ? RH - BACK_R : 0 ))
first() { jq -r '.[0].transactionHash // "-"'; }

STATUS=$(cast call "$ESCROW_ADDRESS" "getJob(uint256)((address,address,uint256,uint64,uint64,uint64,uint64,uint8,bytes32,bytes32))" "$JOB" --rpc-url "$DEST_RPC" | tr -d '()' | awk -F', ' '{print $8}')
NAMES=(None Open Funded Submitted Approved Disputed Released Refunded Cancelled)
echo "job #$JOB status: ${NAMES[$STATUS]}"

FUND=$(getlogs "$DEST_RPC" "$ESCROW_ADDRESS" "$DF" "JobFunded(uint256,address,address,uint256,uint64)" | first)
SUB=$(getlogs "$DEST_RPC" "$ESCROW_ADDRESS" "$DF" "DeliverableSubmitted(uint256,bytes32,uint64,string)" | first)
APP=$(getlogs "$DEST_RPC" "$ESCROW_ADDRESS" "$DF" "JobApproved(uint256)" | first)
REL=$(getlogs "$DEST_RPC" "$ESCROW_ADDRESS" "$DF" "JobReleased(uint256,address,uint256,uint256,uint8)" | first)
REF=$(getlogs "$DEST_RPC" "$ESCROW_ADDRESS" "$DF" "JobRefunded(uint256,address,uint256,bool)" | first)
IGN=$(getlogs "$DEST_RPC" "$ESCROW_ADDRESS" "$DF" "CallbackIgnored(uint256,uint8,uint64)" | jq -r '[.[].transactionHash] | join(" ")')
WATCH=$(getlogs "$LASNA_RPC" "$REACTIVE_ADDRESS" "$RF" "Watching(uint256,uint8,uint64,uint256)" | jq -r '[.[].transactionHash] | join(" ")')
REQS=$(getlogs "$LASNA_RPC" "$REACTIVE_ADDRESS" "$RF" "CallbackRequested(uint256,uint8,uint8,uint256,uint256)")
REQ_TX=$(echo "$REQS" | jq -r '.[-1].transactionHash // "-"')
REQ_BLK=$(echo "$REQS" | jq -r '.[-1].blockNumber // empty')

echo
echo "Lasna react() txs that started watching: ${WATCH:--}"
echo "Callbacks ignored (too early, harmless):  ${IGN:--}"
echo "Callback requests on Lasna:              $(echo "$REQS" | jq length)"
echo
printf '| step | chain | tx |\n|---|---|---|\n'
printf '| client funded | %s | %s |\n' "$DEST_CHAIN_ID" "$FUND"
printf '| work submitted | %s | %s |\n' "$DEST_CHAIN_ID" "$SUB"
[ "$APP" != "-" ] && printf '| client approved | %s | %s |\n' "$DEST_CHAIN_ID" "$APP"
printf '| react() + requestCallbackV_1_0 | 5318007 | %s |\n' "$REQ_TX"
printf '| destination callback | %s | %s |\n' "$DEST_CHAIN_ID" "$([ "$REL" != "-" ] && echo "$REL (released)" || echo "$REF (refunded)")"

if [ -n "$REQ_BLK" ]; then
  echo; echo "rnk_getCallBackLogs at Lasna block $((REQ_BLK)):"
  curl -s "$LASNA_RPC" -H 'content-type: application/json' \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"rnk_getCallBackLogs\",\"params\":[$((REQ_BLK))]}" | jq '.result // .error'
fi
