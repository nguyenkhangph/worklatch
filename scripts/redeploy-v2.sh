#!/usr/bin/env bash
# One-shot move from the v1 contracts to v2 (revisions + agreed splits):
#   1. pulls the leftover lREACT out of the old reactive contract
#   2. checks both wallets have enough to deploy and run every branch
#   3. runs the tests, deploys v2 (scripts/deploy.sh), then scripts/judge-run.sh
# Uses the existing .env. Writes the run log to proof/v2-run.log.
set -uo pipefail
cd "$(dirname "$0")/.."
mkdir -p proof
exec > >(tee -a proof/v2-run.log) 2>&1
set -a; source .env; set +a
say() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }
A=$(cast wallet address --private-key "$PRIVATE_KEY")
B=$(cast wallet address --private-key "$CLIENT_PRIVATE_KEY")

say "1/5 Withdraw leftover lREACT from the v1 reactive contract"
OLD=${REACTIVE_ADDRESS:-}
if [ -n "$OLD" ]; then
  BAL=$(cast balance "$OLD" --rpc-url "$LASNA_RPC")
  if [ "$BAL" -gt 0 ]; then
    cast send "$OLD" "withdraw(uint256)" "$BAL" --rpc-url "$LASNA_RPC" --private-key "$PRIVATE_KEY" >/dev/null \
      && echo "withdrew $(cast from-wei "$BAL") lREACT from $OLD" || echo "withdraw skipped (not owner or already empty)"
  fi
  echo "v1 escrow $ESCROW_ADDRESS, v1 reactive $OLD (kept as history)"
fi

say "2/5 Balances"
A_ETH=$(cast balance "$A" --rpc-url "$DEST_RPC"); A_RN=$(cast balance "$A" --rpc-url "$LASNA_RPC"); B_ETH=$(cast balance "$B" --rpc-url "$DEST_RPC")
echo "A (freelancer/deployer) Sepolia $(cast from-wei "$A_ETH") ETH, Lasna $(cast from-wei "$A_RN") lREACT"
echo "B (client)              Sepolia $(cast from-wei "$B_ETH") ETH"
# frugal funding for v2
export ESCROW_GAS_BUDGET_WEI=2000000000000000   # 0.002 ETH callback budget in the escrow
export PROXY_DEPOSIT_WEI=2000000000000000       # 0.002 ETH depositTo() on the Sepolia callback proxy
export REACTIVE_FUND_WEI=100000000000000000     # 0.1 lREACT in the reactive contract
export SYSTEM_DEPOSIT_WEI=300000000000000000    # 0.3 lREACT depositTo() on the Lasna system contract
sed -i -e "s|^ESCROW_GAS_BUDGET_WEI=.*|ESCROW_GAS_BUDGET_WEI=$ESCROW_GAS_BUDGET_WEI|" -e "s|^PROXY_DEPOSIT_WEI=.*|PROXY_DEPOSIT_WEI=$PROXY_DEPOSIT_WEI|" \
       -e "s|^REACTIVE_FUND_WEI=.*|REACTIVE_FUND_WEI=$REACTIVE_FUND_WEI|" -e "s|^SYSTEM_DEPOSIT_WEI=.*|SYSTEM_DEPOSIT_WEI=$SYSTEM_DEPOSIT_WEI|" .env
NEED=0
[ "$A_ETH" -lt 6000000000000000 ] && { echo "NEED: A needs at least 0.006 Sepolia ETH (Google Cloud faucet)"; NEED=1; }
[ "$A_RN" -lt 420000000000000000 ] && { echo "NEED: A needs at least 0.42 lREACT. Send Sepolia ETH to the Lasna faucet 0x9b9BB25f1A81078C544C829c5EB7822d747Cf434 (0.005 ETH = 0.5 lREACT)"; NEED=1; }
[ "$B_ETH" -lt 2600000000000000 ] && { echo "NEED: B needs at least 0.0026 Sepolia ETH (send some from A)"; NEED=1; }
[ $NEED = 1 ] && { echo "Top up, then run this script again."; exit 1; }

say "3/5 Tests"
(cd contracts && forge test > ../proof/v2-tests.log 2>&1); RC=$?
tail -3 proof/v2-tests.log
[ $RC = 0 ] || { echo "Tests failed, stopping"; exit 1; }

say "4/5 Deploy v2"
./scripts/deploy.sh || { echo "Deploy failed"; exit 1; }
set -a; source .env; set +a
echo "v2 escrow $ESCROW_ADDRESS, v2 reactive $REACTIVE_ADDRESS"
sleep 20

say "5/5 Run every branch + verify"
./scripts/judge-run.sh
echo
echo "Send Claude: cat proof/branches.md web/public/config.json"
