# WorkLatch

[![CI](https://github.com/nguyenkhangph/worklatch/actions/workflows/ci.yml/badge.svg)](https://github.com/nguyenkhangph/worklatch/actions/workflows/ci.yml)

**Freelancer sends one link. Client funds once. If nobody objects, the money arrives by itself when the review window closes. Miss the deadline and the client is refunded. No bot, no platform, no claim button.**

Reactive Omni Buildathon, track **Set It and Forget It**. Live on **Ethereum Sepolia + Reactive Lasna** (v2, every branch) and on **Base + Reactive mainnet with real USDC** (v3).

![WorkLatch landing page](docs/landing.png)

WorkLatch is a job escrow whose every outcome is executed by [Reactive Network](https://dev.reactive.network/). After the client's single `fund()` transaction, nobody has to press a button, run a keeper or call `claim()`:

| What happens | Who executes it |
|---|---|
| Client approves | Reactive sees `JobApproved` and calls back `release()` right away |
| Client stays silent until the review window ends | Reactive's Cron heartbeat notices the deadline and calls back `release()` |
| Client asks for changes inside the window (max 2) | Reactive re-arms the refund timer from the fresh delivery deadline; resubmit and the review clock starts again |
| Client disputes inside the window | Reactive stops watching. Auto-pay is blocked; funds stay locked until both sides agree a split on-chain, or one side gives in (no arbiter, by design) |
| Freelancer does not submit by the deadline | Reactive's Cron heartbeat calls back `refund()` to the client |

Upwork and Fiverr have the same "silent client = paid" rule, but the platform executes it and then holds the money for days. In WorkLatch the rule lives in two contracts and executes itself the moment it applies.

## For judges

One-screen summary with live status of every job: **[worklatch.xyz/#/judge](https://worklatch.xyz/#/judge)**. Every transaction with explorer links and measured timing: [TRANSACTIONS.md](TRANSACTIONS.md).

**Deployed contracts on testnet (v2)**

| Contract | Chain | Address |
|---|---|---|
| `WorkLatchEscrow` (destination) | Ethereum Sepolia (11155111) | [`0xb9f83fa8E13414c8EfBDe5BBB37AD2012eC05469`](https://sepolia.etherscan.io/address/0xb9f83fa8E13414c8EfBDe5BBB37AD2012eC05469) |
| `WorkLatchReactive` (reactive) | Reactive Lasna (5318007) | [`0xB95f830C465C3864b633Ab1fa65e91c899519891`](https://lasna.reactscan.net/address/0xB95f830C465C3864b633Ab1fa65e91c899519891) |

Both are source-verified (exact match) on Sourcify. v2 adds revisions and agreed splits; the v1 pair (`0xff94A5F9…`, `0x1959FD38…`) ran every other branch first and stays live as history, see [TRANSACTIONS.md](TRANSACTIONS.md#v1-contracts).

**Every branch on v2** (origin = last human action; after it nobody acts)

| Job | Branch | Origin tx (Sepolia) | `react()` tx (Lasna) | Callback tx (Sepolia) | Timing |
|---|---|---|---|---|---|
| [#1](https://worklatch.xyz/#/job/1) | client silent, paid | submit [`0x8859f835…373d60`](https://sepolia.etherscan.io/tx/0x8859f835625a1ba36b104e686fee793b527c2dd2e5b8633fb19f3b3878373d60) | Cron tick [`0x1f154c3b…bffffc`](https://lasna.reactscan.net/tx/0x1f154c3b752741add1e093c0452c526ff95204f22243debb9af4e56388bffffc) | `release()` [`0xbc054ccc…b2ec1c`](https://sepolia.etherscan.io/tx/0xbc054ccc97d84218c25c1d1efec2a061a8c118a394a62f20374f3f9f70b2ec1c) | 72 s after submit (60 s window) |
| [#2](https://worklatch.xyz/#/job/2) | client approves | approve [`0xc03b71ce…4b6ea2`](https://sepolia.etherscan.io/tx/0xc03b71ced944479dabd2f0776927101d2784af157ea9d4bd5998463f454b6ea2) | [`0xe309ecc4…303362`](https://lasna.reactscan.net/tx/0xe309ecc4b4cf8d3f627e730caa2ed1e68abfc0441b41dbf9b395709d0e303362) | `release()` [`0x6c9ac383…c2f29a`](https://sepolia.etherscan.io/tx/0x6c9ac383abd4931b659802090a46c627851007c66b23f3813540059269c2f29a) | 12 s |
| [#3](https://worklatch.xyz/#/job/3) | missed deadline, refunded | fund [`0x8917d271…c65344`](https://sepolia.etherscan.io/tx/0x8917d27108d537c973b98c3754bb90a1e6329c46f303374ba181ec65c9c65344) | Cron tick [`0x2594d428…8b8ab1`](https://lasna.reactscan.net/tx/0x2594d4287de9c94c3ac4902466510f83430d9f7d3cdb40718bacd8a9bd8b8ab1) | `refund()` [`0xa9512fdd…178e0f`](https://sepolia.etherscan.io/tx/0xa9512fdd7d40e6803fa3103a0b91d3eaddef3bd37ac0972941ceed1019178e0f) | 84 s after fund (60 s window) |
| [#8](https://worklatch.xyz/#/job/8) | **revision**: client asks for changes, freelancer resubmits, client silent | resubmit [`0x1560403e…8f08f5`](https://sepolia.etherscan.io/tx/0x1560403ef8c19d3023cb0c71754d4c4857d168bfee6ecce150433577108f08f5) (revision [`0x8c503156…ecccfd`](https://sepolia.etherscan.io/tx/0x8c503156c2fd2b942502788565dc80df4ad28ac1443764c2796354d61becccfd), re-armed on Lasna [`0x9779ea2d…7f1747`](https://lasna.reactscan.net/tx/0x9779ea2d22c0e30e4ad24385d0692c9261f374b7db5b03e82f3397f3a57f1747)) | Cron tick [`0x516b4fac…5d8a7d`](https://lasna.reactscan.net/tx/0x516b4facec18a43b989ea73d1240455134376ebf3070fcac352851a26c5d8a7d) | `release()` [`0xdb9a8866…bd6188`](https://sepolia.etherscan.io/tx/0xdb9a88661f2e93454d3a20abacb0cb91bdf0b35bc32b69e50c1631b4babd6188) | 72 s after resubmit (60 s window) |
| [#4](https://worklatch.xyz/#/job/4) | **dispute + split**: nothing auto-paid, then 50/50 agreed | dispute [`0x274d8ad9…165f1a`](https://sepolia.etherscan.io/tx/0x274d8ad9329bd1a03aa97b38174d9f1a486854bc388e9016b336d0771c165f1a) | none while disputed (the retries after the outage were all ignored, see the note) | `proposeSplit` [`0x897bf6c8…47884b`](https://sepolia.etherscan.io/tx/0x897bf6c81c18c1426094b97a11848ddb1e0f8746f3c63dcdff167d1fd847884b), `acceptSplit` [`0x9e01ceb5…49500e`](https://sepolia.etherscan.io/tx/0x9e01ceb5fedcddb25e5b540b9c74ffc5515e65c3479d60984dc339403849500e) | settled by the two parties |
| [#11](https://worklatch.xyz/#/job/11), [#12](https://worklatch.xyz/#/job/12) | two jobs pending at once, both refunded | fund [`0x7b37022e…61f40c`](https://sepolia.etherscan.io/tx/0x7b37022e666708c7b0f35864692265870e842a50be111b2161bb62492261f40c), [`0xeaa7abed…73f3fd`](https://sepolia.etherscan.io/tx/0xeaa7abed04674dc909f093ccee62419c953a6058bba5e259703b50502a73f3fd) | Cron ticks [`0x0962d7e3…70471f`](https://lasna.reactscan.net/tx/0x0962d7e3e114e71e86b26e4112a8edff9265eeb49d708d038e4eecb58f70471f), [`0xfde74456…1ddd86`](https://lasna.reactscan.net/tx/0xfde7445657f6c6dd17cda5e9be6310b94a7a2a8f640ca7b7c8c40d99e91ddd86) | `refund()` [`0xd8b0b6cc…cd3b08`](https://sepolia.etherscan.io/tx/0xd8b0b6cc3374d7b5be54e80b9539c8b6fc403b6b9f55849b2667c17b78cd3b08), [`0x52d7159f…a88860`](https://sepolia.etherscan.io/tx/0x52d7159f23ad4117fae03086d8e4f8d134fc141ac016225ea8a7d27d53a88860) | 24 s and 12 s after their deadlines (60 s windows) |

Each `react()` transaction is confirmed by `rnk_getCallBackLogs` at its Lasna block (one `Callback` log to chain `0xaa36a7`, recipient the escrow, gas limit 1 000 000). Run it yourself: `./scripts/proof.sh <jobId>`.

**On mainnet, with real USDC (v3)**: [worklatch.xyz/?net=mainnet#/judge](https://worklatch.xyz/?net=mainnet#/judge)

| Contract | Chain | Address |
|---|---|---|
| `WorkLatchEscrow` v3 | Base (8453) | [`0xC29c0D174f97af9978Dc2A5B6806E4976AE39F61`](https://basescan.org/address/0xC29c0D174f97af9978Dc2A5B6806E4976AE39F61) |
| `WorkLatchReactive` | Reactive mainnet (1597) | [`0xC29c0D174f97af9978Dc2A5B6806E4976AE39F61`](https://reactscan.net/address/0xC29c0D174f97af9978Dc2A5B6806E4976AE39F61) |

Same address on both chains because the same fresh deployer used nonce 0 on each. Both are source-verified (exact match) on Sourcify. Every job is 1 USDC (Circle, `0x833589fC…02913`):

| Job | Branch | Origin tx (Base) | `react()` tx (Reactive) | Callback tx (Base) | Timing |
|---|---|---|---|---|---|
| [#1](https://worklatch.xyz/?net=mainnet#/job/1) | client approves | approve [`0xb5388d40…821a50`](https://basescan.org/tx/0xb5388d401e7586c65950354dd0c17cf1c56586c035fc2e09d107fb68d8821a50) | [`0xee920207…1399d7`](https://reactscan.net/tx/0xee9202074f4f57b8ef3faaa9774259e58619fd69804067123beaf4fa811399d7) | `release()` [`0xfa9071a4…3c906a`](https://basescan.org/tx/0xfa9071a4358011f8ba308dc26e355c47e01b53cbdbbc1d3b526ac3068e3c906a) | 1 s |
| [#2](https://worklatch.xyz/?net=mainnet#/job/2) | client silent, paid | submit [`0xe0c8837e…99ff42`](https://basescan.org/tx/0xe0c8837e46de3be882ce56e15e0ad9d4cd98bff21db8a7bdaa34295eba99ff42) | Cron tick [`0x31c5189d…0f3168`](https://reactscan.net/tx/0x31c5189de3e1956038409e566b6dd3d3f3400243a92188ba49621a4fad0f3168) | `release()` [`0xdb921779…f752c8`](https://basescan.org/tx/0xdb92177956fc01b693aafb2f8401906987ce25cfa6db1c01233be91f0cf752c8) | 62 s after submit (60 s window) |
| [#3](https://worklatch.xyz/?net=mainnet#/job/3) | missed deadline, refunded | fund [`0x761fb450…b0e114`](https://basescan.org/tx/0x761fb450fe1bcb2db0ed311a75d5ca8ae8982f498ca65b7c2d50992bf7b0e114) | Cron tick [`0x42bbfe71…2329f0`](https://reactscan.net/tx/0x42bbfe71e64ee697bbb67dfb3f15430ad6e7d3254735b3a840563e8db32329f0) | `refund()` [`0xd041b250…87d5f3`](https://basescan.org/tx/0xd041b2508b99bcfcf57661be026bd9bad0e3a2a2c4b5456f8fd27b556887d5f3) | 61 s after fund (60 s window) |
| [#4](https://worklatch.xyz/?net=mainnet#/job/4) | revision, then silent | resubmit [`0x41d8d51c…463dbf`](https://basescan.org/tx/0x41d8d51c1f4ef7793688c96e0d15468e4b975e9a74f78d4b24a6dd49c5463dbf) (revision [`0x6e73c053…1f7073`](https://basescan.org/tx/0x6e73c053f33754c526688c53b305a2b2e57959b26a09414e45f4e36e561f7073), re-armed [`0xb97f340c…972ff2`](https://reactscan.net/tx/0xb97f340c49e9bc3149533ebf73ee7337e441799043dd7849e1a6061172972ff2)) | Cron tick [`0x782d3288…78e89d`](https://reactscan.net/tx/0x782d3288aedbb7119cc7531b10ac985044628875c4f0f18315b1888adb78e89d) | `release()` [`0x0b50c629…d05e32`](https://basescan.org/tx/0x0b50c629913c12e89ec563ea29ba0bc7f2ab598d72fe0389c07221d2b3d05e32) | 63 s after resubmit (60 s window) |
| [#5](https://worklatch.xyz/?net=mainnet#/job/5) | dispute + split | dispute [`0x1b4cfef7…479063`](https://basescan.org/tx/0x1b4cfef70c63d9ff98d1857c67df8975d14943c9c3f4b5c805879f20d4479063) | none: Reactive stopped watching | `proposeSplit` [`0x2eaf134e…6708fe`](https://basescan.org/tx/0x2eaf134e6236444dc892907749ddd576de3600e5b6b3210cf400eb2be86708fe), `acceptSplit` [`0x16e68a0c…3c00e1`](https://basescan.org/tx/0x16e68a0c121cd28d7ccc4d2f0b88e8510aeebde274d898ba706cd26b2e3c00e1) | nothing auto-paid; 50/50 agreed, 0.5 USDC each |

The whole mainnet run cost 0.51 REACT of the reactive contract's reserve (about one US cent) and a few cents of Base gas. Base settles a block every 200 ms, so a Cron-driven payout lands within about 3 s of its deadline.

**What went wrong on v2, and what it taught us.** During the v2 run the reactive contract ran out of lREACT twice. On Lasna every `react()` costs 0.01 to 0.02 lREACT and Cron10 ticks about every 11 s while any job is pending, so a busy demo burns about 0.05 lREACT per minute; 0.4 lREACT lasted 8 minutes. While in debt the contract processes nothing, and the events it missed are not replayed. Consequences, all visible on-chain: job #10 was refunded only after we topped up (rerun cleanly as jobs #11 and #12 once the reserve was funded); jobs #4 and #9 had settled while Reactive was paused, so it kept asking to settle them until `MAX_ATTEMPTS` (the escrow ignored every one, `CallbackIgnored`, and Reactive emitted `GaveUp`); jobs #5, #6 and #7 were funded while it was paused and were settled a day later with `fallbackSettle()` from an ordinary wallet ([`0x104cecb6…f6f27d`](https://sepolia.etherscan.io/tx/0x104cecb6b3db81aa96d90274e71249f3715cb170a9d3ace16e3f0f9e04f6f27d) paid the freelancer, [`0x50ff01a6…6809af`](https://sepolia.etherscan.io/tx/0x50ff01a63799e964fdf71c278364a67a043bca2a702fdb32558f6cdb4b6809af) and [`0x87aa34e0…d2df6e`](https://sepolia.etherscan.io/tx/0x87aa34e0ca2c5b1356146cd3665bbbb19742766f91006d793ae200fec9d2df6e) refunded the client), the safety net working for real. Fixes we would ship next: subscribe to `CallbackIgnored` and unwatch terminal jobs at once, and use Cron100 outside demos (10× cheaper, about 2 minutes of extra latency).

**Demo video:** https://youtu.be/cLb3QLiSz_Y · **Web app:** https://worklatch.xyz (try [job #8](https://worklatch.xyz/#/job/8), the revision run)

Every settled job also has a printable receipt (`worklatch.xyz/#/receipt/<id>`, e.g. [job #8](https://worklatch.xyz/#/receipt/8)) with the terms, the delivered file hash, how it settled and every transaction, plus a drop-zone to check a received file against the delivered hash. Every job page in the web app shows the same chain for that job, live: the Sepolia transaction for each step, the Lasna `react()` transaction that handled it, the callback transaction, and the `rnk_getCallBackLogs` check.

## v3: USDC jobs, for mainnet

The contracts in this repo are v3 (the v2 deployment above is commit [`6b7f525`](https://github.com/nguyenkhangph/worklatch/tree/6b7f5254e1d022721ae6404b1056c164aa476514)). A freelancer can now price a job in an ERC-20, in practice Circle USDC, with `createJobWithToken(client, token, amount, …)`; the client approves the escrow and calls the same `fund()`. Everything else is unchanged: the escrow emits the same events with the same layout, so the same `WorkLatchReactive` drives ETH and USDC jobs alike.

- Token escrow is accounted per token (`lockedToken`) and never mixes with the ETH that pays callback fees, so `pay()` still cannot touch a client's money.
- `fund()` checks the balance actually received, so fee-on-transfer tokens are refused instead of under-funding a job.
- A payout the token refuses (a USDC-blacklisted address, say) is credited to `owedToken` instead of reverting, so a Reactive callback can never get stuck on one recipient; the recipient pulls it later with `withdrawToken()`.
- Tokens that return nothing from `transfer` (USDT-style) work too.

`scripts/mainnet.sh` deploys v3 on **Base mainnet + Reactive mainnet** (callback proxy `0xCc780DdE…4a068`, Base USDC `0x833589fC…02913`) and runs every branch with 1 USDC per job; the runs are in the table above. The web app has a network switch (Testnet / Mainnet · USDC); on mainnet the create form prices jobs in USDC and the client's wallet approves, then funds.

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
4. The client may ask for changes up to twice inside the review window (`requestRevision`): the job goes back to Funded with a fresh delivery deadline and Reactive re-arms the refund timer from the `RevisionRequested` event. A dispute can end with `proposeSplit` / `acceptSplit`, settled immediately on-chain.
5. From here the outcome is automatic (table above). When the last pending job settles, the reactive contract unsubscribes from Cron, so an idle WorkLatch costs nothing.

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
cd contracts && forge test     # 73 unit and fuzz tests + 4 invariants, also run in CI on every push
```

`test/Token.t.sol` runs the v3 USDC paths (14 tests: every branch paid in a 6-decimal token, fee-on-transfer refused, missing allowance, blacklisted recipient then `withdrawToken`, no-return-value tokens, mixed ETH and USDC jobs pending together, split conservation fuzz). It inherits the ETH suite, so Foundry also re-runs the 57 ETH tests against the same harness and prints 131 passes.

`test/Invariant.t.sol` throws random sequences at the escrow (create, fund, submit, approve, revisions, dispute, agreed splits, concessions, Reactive callbacks at any time and any number of times, fallbacks, proxy fee collection, clock jumps up to 40 days) and checks after every call that escrowed and owed money is fully backed, `totalLocked` equals the sum of open jobs, every wei that came in is either locked or was settled exactly once, and a settled job never changes again.

The unit tests cover every branch (approve, silent, revision, dispute, split, missed deadline), revision limits and the re-armed refund timer, split math with the fee on the freelancer's part only, counter-offers and stale acceptances, callbacks before the deadline, duplicate callbacks, a stranger calling `release`, the proxy with the wrong reactive sender, `react()` from a non-system caller, foreign logs, Cron on/off, retry and give-up, fee split, gas-budget isolation, a reverting recipient, value conservation, the callback gas budget, Cron batching (at most 8 jobs per tick), `fallbackSettle` for every status, bad parameters and every caller check.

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
BRANCH=revision ./scripts/demo.sh
./scripts/judge-run.sh             # silent + approve + refund + dispute/split + revision + two parallel jobs, then verifies both contracts
./scripts/proof.sh <jobId>         # the same table for any existing job
cd web && npm run build            # deploy web/dist anywhere static (Vercel, GitHub Pages)
```

`deploy.sh` funds the reactive contract on Lasna (`depositTo` on the system contract) and the escrow on Sepolia (`depositTo` on the callback proxy) **before** any job event, and prints `debt()` for both. If either debt is above zero, callbacks stop; the web app footer shows both debts live.

## Repository

```
contracts/src/WorkLatchEscrow.sol     destination: escrow, deadlines, callback entry points
contracts/src/WorkLatchReactive.sol   Lasna: subscriptions, Cron on/off, callback requests
contracts/test/                       Foundry unit, fuzz and invariant tests + mock system contract and mock USDC
contracts/script/Deploy.s.sol         forge deploy scripts
scripts/deploy.sh, demo.sh, proof.sh  testnet deploy, end-to-end demo, proof table with cast
scripts/judge-run.sh                  runs every remaining branch + source verification
scripts/mainnet.sh                    v3 on Base + Reactive mainnet: deploy, every branch with 1 USDC, verify
.github/workflows/ci.yml              forge build + test and web build on every push
scripts/local-devnet.mjs              local two-chain rehearsal
web/                                  Vite + React + viem + three.js app
```

Reactive library: `contracts/lib/reactive-lib-omni`, vendored from [Reactive-Network/reactive-lib-omni](https://github.com/Reactive-Network/reactive-lib-omni) (commit `3ade0dc`).

## Limits, stated plainly

- No arbitration. A dispute locks the funds until the two sides agree a split (`proposeSplit` + `acceptSplit`) or one side gives in. That is deliberate: an arbiter would need an oracle or a person, which breaks "set it and forget it".
- One currency per job: ETH or one ERC-20 such as USDC (fee-on-transfer tokens are refused). One milestone per job.
- The live testnet demo caps both windows at 5 minutes in the web form. While any job is pending the reactive contract listens to Cron10, and each tick is billed (about 0.05 lREACT per minute on Lasna), so a job left open for days would drain the demo budget. A production deployment would use Cron100 or Cron1000 and a funded reserve.
- If Reactive is down or out of funds, `fallbackSettle()` lets anyone apply the same rule by hand one day after the deadline (button on the job page). Jobs #5 to #7 on v2 were settled this way.
- Not audited. v3 runs on mainnet with 1 USDC jobs; keep amounts small.

## License

MIT
