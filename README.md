# WorkLatch

[![CI](https://github.com/nguyenkhangph/worklatch/actions/workflows/ci.yml/badge.svg)](https://github.com/nguyenkhangph/worklatch/actions/workflows/ci.yml)

**Freelancer sends one link. Client funds once. If nobody objects, the money arrives by itself when the review window closes. Miss the deadline and the client is refunded. No bot, no platform, no claim button.**

Reactive Omni Buildathon, track **Set It and Forget It**. Live on **Ethereum Sepolia + Reactive Lasna**.

![WorkLatch landing page](docs/landing.png)

WorkLatch is a job escrow whose every outcome is executed by [Reactive Network](https://dev.reactive.network/). After the client's single `fund()` transaction, nobody has to press a button, run a keeper or call `claim()`:

| What happens | Who executes it |
|---|---|
| Client approves | Reactive sees `JobApproved` and calls back `release()` right away |
| Client stays silent until the review window ends | Reactive's Cron heartbeat notices the deadline and calls back `release()` |
| Client disputes inside the window | Reactive stops watching. Auto-pay is blocked, funds stay locked (no arbiter, by design) |
| Freelancer does not submit by the deadline | Reactive's Cron heartbeat calls back `refund()` to the client |

Upwork and Fiverr have the same "silent client = paid" rule, but the platform executes it and then holds the money for days. In WorkLatch the rule lives in two contracts and executes itself the moment it applies.

## For judges

One-screen summary with live status of every job: **[worklatch.xyz/#/judge](https://worklatch.xyz/#/judge)**. Every transaction with explorer links and measured timing: [TRANSACTIONS.md](TRANSACTIONS.md).

**Deployed contracts**

| Contract | Chain | Address |
|---|---|---|
| `WorkLatchEscrow` (destination) | Ethereum Sepolia (11155111) | [`0xff94A5F9CF0b0B0b77b62B625b1D243A5D29e667`](https://sepolia.etherscan.io/address/0xff94A5F9CF0b0B0b77b62B625b1D243A5D29e667) |
| `WorkLatchReactive` (reactive) | Reactive Lasna (5318007) | [`0x1959FD38Ff664169D204179fAA41F974BD546814`](https://lasna.reactscan.net/address/0x1959FD38Ff664169D204179fAA41F974BD546814) |

**Full loop, job #1: client silent, Reactive pays when the review window ends**

| Step | Chain | Transaction |
|---|---|---|
| Origin: freelancer submits work (`DeliverableSubmitted`) | Sepolia | [`0x4e3657591ec4d2be787827c342445d4f174fc81f4638080195415032743cc067`](https://sepolia.etherscan.io/tx/0x4e3657591ec4d2be787827c342445d4f174fc81f4638080195415032743cc067) |
| Cron tick → `react()` → `requestCallbackV_1_0(release)` | Lasna | [`0x89853c808c7af0e429f16b38202e4287214a1bd29976c7163c1e578c7ade1e8f`](https://lasna.reactscan.net/tx/0x89853c808c7af0e429f16b38202e4287214a1bd29976c7163c1e578c7ade1e8f) |
| Destination callback: `release()` pays the freelancer (`JobReleased`) | Sepolia | [`0x1695b8fbd793bde18ce4e0fdc24e748e52f3d88592fb8d0fea92d1c0de09fd29`](https://sepolia.etherscan.io/tx/0x1695b8fbd793bde18ce4e0fdc24e748e52f3d88592fb8d0fea92d1c0de09fd29) |

The `react()` transaction is confirmed by `rnk_getCallBackLogs` at its Lasna block: one `Callback` log to chain `0xaa36a7` (Sepolia), recipient the escrow, gas limit 1 000 000.

**Other branches**, all on the same contracts (details and timing in [TRANSACTIONS.md](TRANSACTIONS.md))

| Branch | Origin tx (Sepolia) | `react()` tx (Lasna) | Callback tx (Sepolia) |
|---|---|---|---|
| #2 client approves, paid 12 s later | [`0xafaf5306…c2fa14`](https://sepolia.etherscan.io/tx/0xafaf5306be7df1be0e03b9918a097cf651123767e5598653ea78ff3469c2fa14) | [`0x487183d9…a12335`](https://lasna.reactscan.net/tx/0x487183d9e800e946c1cca605d085e859c273c304508e8fa2fbd32ea68aa12335) | [`0x69b6c89a…e2f52a`](https://sepolia.etherscan.io/tx/0x69b6c89a076b1815f69e98e0b152d09e7cebd9fb5a71c056135591f732e2f52a) |
| #3 missed deadline, client refunded | [`0xaa80e018…207e82`](https://sepolia.etherscan.io/tx/0xaa80e018634343a28ea7507a6441f5b0b1cd1d21ab2f41cb6e5fbfe7cc207e82) | [`0x69d1ef35…9d8d5e`](https://lasna.reactscan.net/tx/0x69d1ef35d92ba3572836281dc9e4b66fdb971a587465cc18a3c67fb04c9d8d5e) | [`0xac6919f4…083c46`](https://sepolia.etherscan.io/tx/0xac6919f4e84f3a01495389f344d5e8081c7e6b1c47a1fed3874b064cee083c46) |
| #4 dispute blocks pay | [`0x789db9d1…f7ec0b`](https://sepolia.etherscan.io/tx/0x789db9d14d5c073fe7e60caec0a685e3328b20f5fe0b0d2299c9af3390f7ec0b) | [`0x2fcd6e58…dbf758`](https://lasna.reactscan.net/tx/0x2fcd6e58614aca7b26ee52925efec2feec144448fe02790b771a8ef99edbf758) (stops watching) | none, by design; later `refundDisputed` [`0xd562c835…9479d1`](https://sepolia.etherscan.io/tx/0xd562c835a8388890d5791850c4b256fc0f16ba3a0b14cd4c5c3514a2519479d1) |
| #5 and #6 two jobs pending at once | [`0x8bd8608e…48ccc8`](https://sepolia.etherscan.io/tx/0x8bd8608e7fb4eaaa9da552c989270d462bbf6cf02b37bc735029d2933c48ccc8), [`0xb0d2ff65…082379`](https://sepolia.etherscan.io/tx/0xb0d2ff6567e7a2229b2874dca046c5ca8fc28abee4ba73a0eacbd56bf7082379) | [`0x74837067…380a62`](https://lasna.reactscan.net/tx/0x74837067befa007778ef06fc82258b8d87c9c25bb26132a3fc8355dcf4380a62), [`0xcbb601b4…57d7f8`](https://lasna.reactscan.net/tx/0xcbb601b4ab57ff2c708dfe7c8b3e5baec0e4ca57bad7f478f1c7e70a2457d7f8) | [`0x1e60fcf7…e2e272`](https://sepolia.etherscan.io/tx/0x1e60fcf7ba483681258b47cbf8932096bfa96a7909a82bb9dba26b3cc2e2e272), [`0xc399eebb…3218fb`](https://sepolia.etherscan.io/tx/0xc399eebb1cb31376e012766bc3f1c81415160a5da8a576577b2c4f18553218fb) |

Both contracts are source-verified (exact match) on Etherscan (Sepolia), Reactscan (Lasna) and Sourcify.

**Demo video:** https://youtu.be/1edxJK3NcdM · **Web app:** https://worklatch.xyz (try [job #1](https://worklatch.xyz/#/job/1))

Every job page in the web app shows the same chain for that job, live: the Sepolia transaction for each step, the Lasna `react()` transaction that handled it, the callback transaction, and the `rnk_getCallBackLogs` check.

## How it works

```
 Ethereum Sepolia (11155111)                  Reactive Lasna (5318007)
┌──────────────────────────┐   JobFunded       ┌───────────────────────────────┐
│ WorkLatchEscrow          │──DeliverableSub──▶│ WorkLatchReactive             │
│  createJob / fund        │   JobApproved     │  mirrors every funded job     │
│  submit(workHash)        │   JobDisputed     │  Cron10 subscribed ONLY while │◀── Cron10 tick
│  approve / dispute       │   JobReleased     │  a job is pending             │    (0x…fffFfF)
│                          │   JobRefunded     │                               │
│  release(rvm, id)  ◀─────┼───────────────────│  SYSTEM.requestCallbackV_1_0  │
│  refund(rvm, id)         │  callback proxy   │  (0x8888…8888)                │
└──────────────────────────┘  0xAa14…23b4      └───────────────────────────────┘
```

1. **Freelancer** calls `createJob(client, amount, deliverWindow, reviewWindow, terms)` and shares `…/#/job/<id>`.
2. **Client** opens the link, reads the terms (their keccak hash is shown and checked), and calls `fund()` once. The delivery clock starts. Reactive starts watching the job and subscribes to Cron.
3. **Freelancer** calls `submit(id, workHash, uri)`. `workHash` is the keccak256 of the delivered file (hashed in the browser) or link, so the client can drop the file they received into the page and check it matches.
4. From here the outcome is automatic (table above). When the last pending job settles, the reactive contract unsubscribes from Cron, so an idle WorkLatch costs nothing.

| Review window running | Paid by the callback |
|---|---|
| ![latch locked, ring counting down](docs/latch-review.png) | ![latch open, coin on the freelancer side](docs/latch-paid.png) |

The 3D latch on each job page is driven by the job's real on-chain state: locked with a countdown ring, red when disputed, and when Reactive's callback lands a light travels from the Reactive node, the bolt opens and the coin moves to whoever was paid.

### Design decisions

- **Deadlines don't emit events**, so a pure event subscription would still need a bot. `WorkLatchReactive` subscribes to the Lasna Cron heartbeat, but only while it has pending jobs (`_cronOn` / `_cronOff`).
- **The destination never trusts the automation blindly.** `release()` and `refund()` check (a) `msg.sender` is the callback proxy, (b) the proxy-injected first argument is our reactive contract, (c) `block.timestamp` is past the deadline, and (d) the job status. An early, duplicate or forged callback is a no-op (`CallbackIgnored`).
- **Retry until confirmed.** A job leaves the reactive contract's pending list only when the escrow emits `JobReleased` / `JobRefunded`. If a callback arrives early (clock skew between chains) or fails, the next tick after `retryDelay` asks again, up to 10 attempts.
- **Callback fees can't touch escrow.** Escrow and gas budget share one ETH balance, so `pay()` is reimplemented to spend only `balance − totalLocked − totalOwed`.
- **A hostile recipient can't block settlement.** Payouts are pushed with a gas cap; if the recipient reverts, the amount is credited to `owed[]` for `withdraw()`.
- **Safety net, not a crutch.** If Reactive were down for `fallbackDelay` (1 day) after a deadline, anyone may call `fallbackSettle()` to apply the same rule. In normal operation nobody calls it.
- **Timing uses `block.timestamp`** everywhere, never block counts.
- **Omni API only:** `SYSTEM.requestCallbackV_1_0`, `onlySystem` on `react()`, payload's first argument is `address(0)`. No deprecated `emit Callback`.

### What we learned on testnet: the callback gas limit covers the proxy too

Our first deployment requested callbacks with a 300 000 gas limit. Reactive delivered every one of them, but each `release()` ran **out of gas**: the limit is the gas of the whole `deliverCallback` transaction, and the callback proxy forwarded only ~57 500 of it to `release()`, which needs ~100 000. Example failed delivery: [`0x846b95f3…1b89`](https://sepolia.etherscan.io/tx/0x846b95f3055520c0aedb3aa99b61603a44d0efaebdc408471a3200083eb11b89) (proxy → first escrow, internal call "Out of gas", gas limit 57 542).

We raised `CALLBACK_GAS_LIMIT` to 1 000 000 (fees are charged on gas used, not the limit) and added `test/GasBudget.t.sol`, which reproduces the failure at 57 542 gas and measures `release()`. The redeployed pair above settled on the first callback. The first escrow's job is not stuck: `fallbackSettle()` pays it out after a day.

## Run it

### 1. Tests

```bash
cd contracts && forge test     # 44 unit and fuzz tests + 4 invariants, also run in CI on every push
```

`test/Invariant.t.sol` throws random sequences at the escrow (create, fund, submit, approve, dispute, concessions, Reactive callbacks at any time and any number of times, fallbacks, proxy fee collection, clock jumps up to 40 days) and checks after every call that escrowed and owed money is fully backed, `totalLocked` equals the sum of open jobs, every wei that came in is either locked or was settled exactly once, and a settled job never changes again.

The unit tests cover every branch (approve, silent, dispute, missed deadline), callbacks before the deadline, duplicate callbacks, a stranger calling `release`, the proxy with the wrong reactive sender, `react()` from a non-system caller, foreign logs, Cron on/off, retry and give-up, fee split, gas-budget isolation, a reverting recipient, value conservation, the callback gas budget, Cron batching (at most 8 jobs per tick), `fallbackSettle` for every status, bad parameters and every caller check.

### 2. Local rehearsal (no testnet needed)

```bash
cd contracts && forge build && cd ..
cd web && npm install && cd ..
node scripts/local-devnet.mjs      # two anvil chains + a stand-in for Reactive Network
cd web && npm run dev              # in another shell
```

`local-devnet.mjs` deploys both contracts, puts a mock system contract at `0x8888…8888` on the "Lasna" anvil, forwards escrow logs to `react()`, emits a Cron10 tick every 10 s while subscribed, and delivers callbacks through an impersonated proxy exactly like the real one (first payload argument overwritten).

### 3. Testnet

Needs Sepolia ETH on two wallets (the Google Cloud Web3 faucet works without a mainnet balance) and lREACT on the deployer: send Sepolia ETH to the Lasna faucet `0x9b9BB25f1A81078C544C829c5EB7822d747Cf434`, 1 ETH = 100 lREACT ([docs](https://dev.reactive.network/reactive-mainnet)). Base Sepolia works too: set `DEST_RPC`, `DEST_CHAIN_ID=84532` and its proxy in `.env`.

```bash
cp .env.example .env               # fill PRIVATE_KEY, CLIENT_PRIVATE_KEY
./scripts/deploy.sh                # escrow → reactive → setReactive → depositTo on BOTH sides
BRANCH=silent  ./scripts/demo.sh   # prints origin / react() / callback tx + rnk_getCallBackLogs
BRANCH=approve ./scripts/demo.sh
BRANCH=refund  ./scripts/demo.sh
BRANCH=dispute ./scripts/demo.sh
./scripts/judge-run.sh             # approve + refund + dispute + two parallel jobs, then verifies both contracts
./scripts/proof.sh <jobId>         # the same table for any existing job
cd web && npm run build            # deploy web/dist anywhere static (Vercel, GitHub Pages)
```

`deploy.sh` funds the reactive contract on Lasna (`depositTo` on the system contract) and the escrow on Sepolia (`depositTo` on the callback proxy) **before** any job event, and prints `debt()` for both. If either debt is above zero, callbacks stop; the web app footer shows both debts live.

## Repository

```
contracts/src/WorkLatchEscrow.sol     destination: escrow, deadlines, callback entry points
contracts/src/WorkLatchReactive.sol   Lasna: subscriptions, Cron on/off, callback requests
contracts/test/                       Foundry unit, fuzz and invariant tests + mock system contract
contracts/script/Deploy.s.sol         forge deploy scripts
scripts/deploy.sh, demo.sh, proof.sh  testnet deploy, end-to-end demo, proof table with cast
scripts/judge-run.sh                  runs every remaining branch + source verification
.github/workflows/ci.yml              forge build + test and web build on every push
scripts/local-devnet.mjs              local two-chain rehearsal
web/                                  Vite + React + viem + three.js app
```

Reactive library: `contracts/lib/reactive-lib-omni`, vendored from [Reactive-Network/reactive-lib-omni](https://github.com/Reactive-Network/reactive-lib-omni) (commit `3ade0dc`).

## Limits, stated plainly

- No arbitration. A dispute locks the funds until the client releases or the freelancer refunds. That is deliberate: an arbiter would need an oracle or a person, which breaks "set it and forget it".
- Native ETH only, one milestone per job.
- If Reactive were down, `fallbackSettle()` lets anyone apply the same rule by hand one day after the deadline (button on the job page). It has never been needed on testnet.
- Testnet only, not audited.

## License

MIT
