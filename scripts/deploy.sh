#!/usr/bin/env bash
# Deploys WorkLatch end to end:
#   1. WorkLatchEscrow on the destination chain (Base Sepolia)
#   2. WorkLatchReactive on Reactive Lasna
#   3. escrow.setReactive(reactive)
#   4. depositTo() on BOTH sides BEFORE any job event (debt > 0 = no callbacks)
#   5. writes the addresses to .env and web/public/config.json
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
[ -f .env ] || { echo "Copy .env.example to .env first"; exit 1; }
set -a; source .env; set +a

SYSTEM=0x8888888888888888888888888888888888888888
SOLC_FLAG=${SOLC_PATH:+--use $SOLC_PATH}

cd contracts
echo "==> [1/5] Deploy WorkLatchEscrow on chain $DEST_CHAIN_ID"
OUT=$(forge script script/Deploy.s.sol:DeployEscrow --rpc-url "$DEST_RPC" --broadcast $SOLC_FLAG 2>&1) || { echo "$OUT"; exit 1; }
ESCROW_ADDRESS=$(echo "$OUT" | grep -oE 'WorkLatchEscrow: 0x[0-9a-fA-F]{40}' | awk '{print $2}')
echo "    escrow   = $ESCROW_ADDRESS"

echo "==> [2/5] Deploy WorkLatchReactive on Lasna"
OUT=$(ESCROW_ADDRESS=$ESCROW_ADDRESS forge script script/Deploy.s.sol:DeployReactive --rpc-url "$LASNA_RPC" --broadcast $SOLC_FLAG 2>&1) || { echo "$OUT"; exit 1; }
REACTIVE_ADDRESS=$(echo "$OUT" | grep -oE 'WorkLatchReactive: 0x[0-9a-fA-F]{40}' | awk '{print $2}')
echo "    reactive = $REACTIVE_ADDRESS"
cd "$ROOT"

echo "==> [3/5] Wire escrow -> reactive"
cast send "$ESCROW_ADDRESS" "setReactive(address)" "$REACTIVE_ADDRESS" \
  --rpc-url "$DEST_RPC" --private-key "$PRIVATE_KEY" >/dev/null

echo "==> [4/5] depositTo() on both sides"
cast send "$SYSTEM" "depositTo(address)" "$REACTIVE_ADDRESS" --value "$SYSTEM_DEPOSIT_WEI" \
  --rpc-url "$LASNA_RPC" --private-key "$PRIVATE_KEY" >/dev/null
cast send "$CALLBACK_PROXY" "depositTo(address)" "$ESCROW_ADDRESS" --value "$PROXY_DEPOSIT_WEI" \
  --rpc-url "$DEST_RPC" --private-key "$PRIVATE_KEY" >/dev/null
echo "    reactive debt = $(cast call $SYSTEM 'debt(address)(uint256)' $REACTIVE_ADDRESS --rpc-url $LASNA_RPC)"
echo "    escrow debt   = $(cast call $CALLBACK_PROXY 'debt(address)(uint256)' $ESCROW_ADDRESS --rpc-url $DEST_RPC)"

echo "==> [5/5] Save addresses"
sed -i.bak -e "s|^ESCROW_ADDRESS=.*|ESCROW_ADDRESS=$ESCROW_ADDRESS|" -e "s|^REACTIVE_ADDRESS=.*|REACTIVE_ADDRESS=$REACTIVE_ADDRESS|" .env && rm -f .env.bak
cat > web/public/config.json <<JSON
{
  "destChainId": $DEST_CHAIN_ID,
  "destRpc": "$DEST_RPC",
  "escrow": "$ESCROW_ADDRESS",
  "lasnaRpc": "$LASNA_RPC",
  "reactive": "$REACTIVE_ADDRESS"
}
JSON
echo "Done. Next: scripts/demo.sh, or cd web && npm run dev"
