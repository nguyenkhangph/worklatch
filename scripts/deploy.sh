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
ENV_FILE=${ENV_FILE:-.env}               # .env.mainnet for the Base + Reactive mainnet deployment
CONFIG_OUT=${CONFIG_OUT:-web/public/config.json}
[ -f "$ENV_FILE" ] || { echo "Copy .env.example to $ENV_FILE first"; exit 1; }
set -a; source "$ENV_FILE"; set +a

SYSTEM=0x8888888888888888888888888888888888888888
SOLC_FLAG=${SOLC_PATH:+--use $SOLC_PATH}

cd contracts
if [ -n "${REUSE_ESCROW:-}" ]; then
  # an escrow from an earlier, interrupted run that was never wired (setReactive is one-time)
  ESCROW_ADDRESS=$REUSE_ESCROW
  [ "$(cast call "$ESCROW_ADDRESS" 'reactive()(address)' --rpc-url "$DEST_RPC")" = 0x0000000000000000000000000000000000000000 ] \
    || { echo "Escrow $ESCROW_ADDRESS is already wired to a reactive contract"; exit 1; }
  echo "==> [1/5] Reusing escrow $ESCROW_ADDRESS on chain $DEST_CHAIN_ID"
else
  echo "==> [1/5] Deploy WorkLatchEscrow on chain $DEST_CHAIN_ID"
  OUT=$(forge script script/Deploy.s.sol:DeployEscrow --rpc-url "$DEST_RPC" --broadcast $SOLC_FLAG 2>&1) || { echo "$OUT"; exit 1; }
  ESCROW_ADDRESS=$(echo "$OUT" | grep -oE 'WorkLatchEscrow: 0x[0-9a-fA-F]{40}' | awk '{print $2}')
  echo "    escrow   = $ESCROW_ADDRESS"
  sed -i.bak -e "s|^ESCROW_ADDRESS=.*|ESCROW_ADDRESS=$ESCROW_ADDRESS|" "$ROOT/$ENV_FILE" && rm -f "$ROOT/$ENV_FILE.bak"
fi

echo "==> [2/5] Deploy WorkLatchReactive on Reactive ($LASNA_RPC)"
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
RCID=$(cast chain-id --rpc-url "$LASNA_RPC")
[ "$RCID" != 5318007 ] && REACTIVE_CHAIN_JSON=",
  \"reactiveChainId\": $RCID${USDC:+,
  \"usdc\": \"$USDC\"}"
sed -i.bak -e "s|^ESCROW_ADDRESS=.*|ESCROW_ADDRESS=$ESCROW_ADDRESS|" -e "s|^REACTIVE_ADDRESS=.*|REACTIVE_ADDRESS=$REACTIVE_ADDRESS|" "$ENV_FILE" && rm -f "$ENV_FILE.bak"
cat > "$CONFIG_OUT" <<JSON
{
  "destChainId": $DEST_CHAIN_ID,
  "destRpc": "$DEST_RPC",
  "escrow": "$ESCROW_ADDRESS",
  "lasnaRpc": "$LASNA_RPC",
  "reactive": "$REACTIVE_ADDRESS"${REACTIVE_CHAIN_JSON:-}
}
JSON
echo "Done. Next: scripts/demo.sh, or cd web && npm run dev"
