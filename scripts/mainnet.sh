#!/usr/bin/env bash
# v3 on mainnet, paid in USDC: escrow on Base (8453), reactive contract on Reactive mainnet (1597).
#   cp .env.mainnet.example .env.mainnet   # fill in the two keys
#   ./scripts/mainnet.sh                   # checks balances, tests, deploys, runs every branch with 1 USDC, verifies
#   SKIP_DEPLOY=1 ./scripts/mainnet.sh     # reuse the addresses already in .env.mainnet
# Writes proof/mainnet.md and web/public/config.mainnet.json. About 20 minutes.
set -uo pipefail
cd "$(dirname "$0")/.."
export ENV_FILE=.env.mainnet
[ -f "$ENV_FILE" ] || { echo "cp .env.mainnet.example .env.mainnet and fill in the keys"; exit 1; }
set -a; source "$ENV_FILE"; set +a
mkdir -p proof
exec > >(tee -a proof/mainnet-run.log) 2>&1
say() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }
for k in PRIVATE_KEY CLIENT_PRIVATE_KEY; do
  [[ "${!k}" =~ ^(0x)?[0-9a-fA-F]{64}$ ]] || { echo "$k in $ENV_FILE is not a private key. Copy it from .env:"; echo "  sed -i \"s|^$k=.*|\$(grep ^$k= .env)|\" $ENV_FILE"; exit 1; }
done
A=$(cast wallet address --private-key "$PRIVATE_KEY") || exit 1
B=$(cast wallet address --private-key "$CLIENT_PRIVATE_KEY") || exit 1
[ "$(cast chain-id --rpc-url "$DEST_RPC")" = 8453 ] || { echo "DEST_RPC is not Base mainnet"; exit 1; }
[ "$(cast chain-id --rpc-url "$LASNA_RPC")" = 1597 ] || { echo "LASNA_RPC is not Reactive mainnet"; exit 1; }

say "1/5 Balances"
A_ETH=$(cast balance "$A" --rpc-url "$DEST_RPC"); A_RE=$(cast balance "$A" --rpc-url "$LASNA_RPC")
B_ETH=$(cast balance "$B" --rpc-url "$DEST_RPC"); B_USDC=$(cast call "$USDC" "balanceOf(address)(uint256)" "$B" --rpc-url "$DEST_RPC" | awk '{print $1}')
for v in "$A_ETH" "$A_RE" "$B_ETH" "$B_USDC"; do [[ "$v" =~ ^[0-9]+$ ]] || { echo "Could not read balances (RPC down?)"; exit 1; }; done
echo "A freelancer/deployer $A: Base $(cast from-wei "$A_ETH") ETH, Reactive $(cast from-wei "$A_RE") REACT"
echo "B client              $B: Base $(cast from-wei "$B_ETH") ETH, $(echo "scale=2; $B_USDC/1000000" | bc) USDC"
lt() { [ "$(echo "$1 < $2" | bc)" = 1 ]; }   # wei values overflow bash integers
NEED=0
# an escrow deployed by an interrupted run but never wired: reuse it instead of paying again
if [ -z "${SKIP_DEPLOY:-}" ] && [ -n "${ESCROW_ADDRESS:-}" ] && [ -z "${REACTIVE_ADDRESS:-}" ]; then
  export REUSE_ESCROW=$ESCROW_ADDRESS
  echo "Reusing the unwired escrow $REUSE_ESCROW from the last run"
fi
if [ -z "${SKIP_DEPLOY:-}" ]; then
  MIN_A=$([ -n "${REUSE_ESCROW:-}" ] && echo 700000000000000 || echo 1500000000000000)
  lt "$A_ETH" "$MIN_A" && { echo "NEED: A needs ~$(cast from-wei "$MIN_A") ETH on Base"; NEED=1; }
  lt "$A_RE" 12500000000000000000 && { echo "NEED: A needs ~12.5 REACT on Reactive mainnet (bridge at portal.reactive.network or withdraw native REACT from an exchange)"; NEED=1; }
fi
lt "$B_ETH" 200000000000000 && { echo "NEED: B needs ~0.0002 ETH on Base"; NEED=1; }
lt "$B_USDC" 4000000 && { echo "NEED: B needs 4 USDC on Base"; NEED=1; }
[ $NEED = 1 ] && { echo "Top up, then run again."; exit 1; }

if [ -z "${SKIP_DEPLOY:-}" ]; then
  say "2/5 Tests"
  (cd contracts && forge test > ../proof/mainnet-tests.log 2>&1) || { tail -20 proof/mainnet-tests.log; echo "Tests failed"; exit 1; }
  tail -1 proof/mainnet-tests.log
  say "3/5 Deploy (Base + Reactive mainnet)"
  CONFIG_OUT=web/public/config.mainnet.json ./scripts/deploy.sh || { echo "Deploy failed"; exit 1; }
  set -a; source "$ENV_FILE"; set +a
  sleep 20
else
  say "2-3/5 Skipped deploy: escrow $ESCROW_ADDRESS reactive $REACTIVE_ADDRESS"
fi
RDEBT=$(cast call 0x8888888888888888888888888888888888888888 "debt(address)(uint256)" "$REACTIVE_ADDRESS" --rpc-url "$LASNA_RPC" | awk '{print $1}')
[ "$RDEBT" != 0 ] && { echo "Reactive contract has debt $RDEBT: depositTo() it first"; exit 1; }

say "4/5 Every branch with 1 USDC"
export PROOF_OUT=proof/mainnet.md TOKEN=$USDC AMOUNT=1000000
{
  echo "# Mainnet runs, paid in USDC ($(date -u +%Y-%m-%dT%H:%MZ))"
  echo
  echo "Escrow (Base 8453) \`$ESCROW_ADDRESS\` · Reactive (Reactive mainnet 1597) \`$REACTIVE_ADDRESS\` · token USDC \`$USDC\`, 1 USDC per job"
  echo
  echo "| branch | job | origin tx (Base) | react tx (Reactive) | callback tx (Base) | origin to callback |"
  echo "|---|---|---|---|---|---|"
} > "$PROOF_OUT"
FAILED=()
for b in ${BRANCHES:-approve silent refund revision dispute}; do
  say "Branch: $b"
  BRANCH=$b ./scripts/demo.sh || FAILED+=("$b")
done

if [ -z "${SKIP_VERIFY:-}" ]; then
  say "5/5 Verify source (Sourcify on both chains, Blockscout on Base)"
  cd contracts
  forge verify-contract --verifier sourcify --chain-id 8453 "$ESCROW_ADDRESS" src/WorkLatchEscrow.sol:WorkLatchEscrow || FAILED+=("verify-escrow-sourcify")
  forge verify-contract --verifier blockscout --verifier-url https://base.blockscout.com/api/ \
    --rpc-url "$DEST_RPC" --guess-constructor-args "$ESCROW_ADDRESS" src/WorkLatchEscrow.sol:WorkLatchEscrow || FAILED+=("verify-escrow-blockscout")
  forge verify-contract --verifier sourcify --chain-id 1597 "$REACTIVE_ADDRESS" src/WorkLatchReactive.sol:WorkLatchReactive || FAILED+=("verify-reactive-sourcify")
  cd ..
fi

say "Done"
cat "$PROOF_OUT"
echo
echo "B now $(echo "scale=2; $(cast call "$USDC" "balanceOf(address)(uint256)" "$B" --rpc-url "$DEST_RPC" | awk '{print $1}')/1000000" | bc) USDC"
echo "reactive REACT left $(cast balance "$REACTIVE_ADDRESS" --ether --rpc-url "$LASNA_RPC")"
[ ${#FAILED[@]} -gt 0 ] && echo "FAILED: ${FAILED[*]}" || echo "All steps OK"
echo "Send Claude: cat proof/mainnet.md web/public/config.mainnet.json"
