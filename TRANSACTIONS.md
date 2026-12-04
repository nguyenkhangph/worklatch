# Transactions

Every WorkLatch job, with the transaction on each chain and the timing measured from block timestamps. Three deployments: **v3 on mainnet** (Base + Reactive mainnet, jobs paid in USDC), **v2 on testnet** (Sepolia + Lasna, every branch including revisions and agreed splits) and **v1** (the first testnet deployment, kept as history). All are source-verified with an exact match.

## v3 on mainnet: Base + Reactive mainnet, paid in USDC

Escrow on Base (8453) and reactive contract on Reactive mainnet (1597), both at `0xC29c0D174f97af9978Dc2A5B6806E4976AE39F61`, source-verified on Sourcify. Every job is 1 USDC (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`). Timings from block timestamps (Base: 200 ms blocks).

| Job | Branch | Step | Chain | Tx |
|---|---|---|---|---|
| 1 | approve | fund | Base | [`0xd2e65a1f5ccecbbc0606177f4f37f64fdf30d553af1159056f7f0ed2d9dfe807`](https://basescan.org/tx/0xd2e65a1f5ccecbbc0606177f4f37f64fdf30d553af1159056f7f0ed2d9dfe807) |
| 1 | | approve (origin) | Base | [`0xb5388d401e7586c65950354dd0c17cf1c56586c035fc2e09d107fb68d8821a50`](https://basescan.org/tx/0xb5388d401e7586c65950354dd0c17cf1c56586c035fc2e09d107fb68d8821a50) |
| 1 | | react() + callback request | Reactive | [`0xee9202074f4f57b8ef3faaa9774259e58619fd69804067123beaf4fa811399d7`](https://reactscan.net/tx/0xee9202074f4f57b8ef3faaa9774259e58619fd69804067123beaf4fa811399d7) |
| 1 | | release() callback, 1 s after approve | Base | [`0xfa9071a4358011f8ba308dc26e355c47e01b53cbdbbc1d3b526ac3068e3c906a`](https://basescan.org/tx/0xfa9071a4358011f8ba308dc26e355c47e01b53cbdbbc1d3b526ac3068e3c906a) |
| 2 | silent | submit (origin) | Base | [`0xe0c8837e46de3be882ce56e15e0ad9d4cd98bff21db8a7bdaa34295eba99ff42`](https://basescan.org/tx/0xe0c8837e46de3be882ce56e15e0ad9d4cd98bff21db8a7bdaa34295eba99ff42) |
| 2 | | Cron tick react() | Reactive | [`0x31c5189de3e1956038409e566b6dd3d3f3400243a92188ba49621a4fad0f3168`](https://reactscan.net/tx/0x31c5189de3e1956038409e566b6dd3d3f3400243a92188ba49621a4fad0f3168) |
| 2 | | release() callback, 62 s after submit | Base | [`0xdb92177956fc01b693aafb2f8401906987ce25cfa6db1c01233be91f0cf752c8`](https://basescan.org/tx/0xdb92177956fc01b693aafb2f8401906987ce25cfa6db1c01233be91f0cf752c8) |
| 3 | refund | fund (origin) | Base | [`0x761fb450fe1bcb2db0ed311a75d5ca8ae8982f498ca65b7c2d50992bf7b0e114`](https://basescan.org/tx/0x761fb450fe1bcb2db0ed311a75d5ca8ae8982f498ca65b7c2d50992bf7b0e114) |
| 3 | | Cron tick react() | Reactive | [`0x42bbfe71e64ee697bbb67dfb3f15430ad6e7d3254735b3a840563e8db32329f0`](https://reactscan.net/tx/0x42bbfe71e64ee697bbb67dfb3f15430ad6e7d3254735b3a840563e8db32329f0) |
| 3 | | refund() callback, 61 s after fund | Base | [`0xd041b2508b99bcfcf57661be026bd9bad0e3a2a2c4b5456f8fd27b556887d5f3`](https://basescan.org/tx/0xd041b2508b99bcfcf57661be026bd9bad0e3a2a2c4b5456f8fd27b556887d5f3) |
| 4 | revision | submit | Base | [`0xa4a2694ee5e1f7da90b1654d2cc94826e6d3f28b9939b892a0b4ee860bb38364`](https://basescan.org/tx/0xa4a2694ee5e1f7da90b1654d2cc94826e6d3f28b9939b892a0b4ee860bb38364) |
| 4 | | requestRevision | Base | [`0x6e73c053f33754c526688c53b305a2b2e57959b26a09414e45f4e36e561f7073`](https://basescan.org/tx/0x6e73c053f33754c526688c53b305a2b2e57959b26a09414e45f4e36e561f7073) |
| 4 | | refund timer re-armed | Reactive | [`0xb97f340c49e9bc3149533ebf73ee7337e441799043dd7849e1a6061172972ff2`](https://reactscan.net/tx/0xb97f340c49e9bc3149533ebf73ee7337e441799043dd7849e1a6061172972ff2) |
| 4 | | resubmit (origin) | Base | [`0x41d8d51c1f4ef7793688c96e0d15468e4b975e9a74f78d4b24a6dd49c5463dbf`](https://basescan.org/tx/0x41d8d51c1f4ef7793688c96e0d15468e4b975e9a74f78d4b24a6dd49c5463dbf) |
| 4 | | Cron tick react() | Reactive | [`0x782d3288aedbb7119cc7531b10ac985044628875c4f0f18315b1888adb78e89d`](https://reactscan.net/tx/0x782d3288aedbb7119cc7531b10ac985044628875c4f0f18315b1888adb78e89d) |
| 4 | | release() callback, 63 s after resubmit | Base | [`0x0b50c629913c12e89ec563ea29ba0bc7f2ab598d72fe0389c07221d2b3d05e32`](https://basescan.org/tx/0x0b50c629913c12e89ec563ea29ba0bc7f2ab598d72fe0389c07221d2b3d05e32) |
| 5 | dispute | dispute | Base | [`0x1b4cfef70c63d9ff98d1857c67df8975d14943c9c3f4b5c805879f20d4479063`](https://basescan.org/tx/0x1b4cfef70c63d9ff98d1857c67df8975d14943c9c3f4b5c805879f20d4479063) |
| 5 | | Reactive stops watching | Reactive | `Unwatched` in block 11297197 |
| 5 | | proposeSplit 50/50 (freelancer) | Base | [`0x2eaf134e6236444dc892907749ddd576de3600e5b6b3210cf400eb2be86708fe`](https://basescan.org/tx/0x2eaf134e6236444dc892907749ddd576de3600e5b6b3210cf400eb2be86708fe) |
| 5 | | acceptSplit (client): 0.5 USDC each | Base | [`0x16e68a0c121cd28d7ccc4d2f0b88e8510aeebde274d898ba706cd26b2e3c00e1`](https://basescan.org/tx/0x16e68a0c121cd28d7ccc4d2f0b88e8510aeebde274d898ba706cd26b2e3c00e1) |

Reactive reserve used for the whole run: 0.51 REACT. Job #5 got no `JobReleased` after its review window (the point of the dispute branch); about seven minutes later the two sides agreed a 50/50 split on-chain, with no arbiter.

## v2 contracts (testnet)

| Contract | Chain | Address |
|---|---|---|
| `WorkLatchEscrow` | Ethereum Sepolia (11155111) | [`0xb9f83fa8E13414c8EfBDe5BBB37AD2012eC05469`](https://sepolia.etherscan.io/address/0xb9f83fa8E13414c8EfBDe5BBB37AD2012eC05469) |
| `WorkLatchReactive` | Reactive Lasna (5318007) | [`0xB95f830C465C3864b633Ab1fa65e91c899519891`](https://lasna.reactscan.net/address/0xB95f830C465C3864b633Ab1fa65e91c899519891) |

Settings: Cron10, retry after 30 s, review window 60 s, delivery window 60 to 120 s, 0.0005 ETH per job, callback gas limit 1 000 000, at most 2 revisions per job.

| Job | Branch | Last human tx (Sepolia) | Lasna `react()` that asked for the callback | Callback (Sepolia) | Timing |
|---|---|---|---|---|---|
| [#1](https://worklatch.xyz/#/job/1) | client silent, paid | submit [`0x8859f835…373d60`](https://sepolia.etherscan.io/tx/0x8859f835625a1ba36b104e686fee793b527c2dd2e5b8633fb19f3b3878373d60) | Cron tick [`0x1f154c3b…bffffc`](https://lasna.reactscan.net/tx/0x1f154c3b752741add1e093c0452c526ff95204f22243debb9af4e56388bffffc) | `release()` [`0xbc054ccc…b2ec1c`](https://sepolia.etherscan.io/tx/0xbc054ccc97d84218c25c1d1efec2a061a8c118a394a62f20374f3f9f70b2ec1c) | 72 s after submit = 60 s window + 12 s |
| [#2](https://worklatch.xyz/#/job/2) | client approves, paid | approve [`0xc03b71ce…4b6ea2`](https://sepolia.etherscan.io/tx/0xc03b71ced944479dabd2f0776927101d2784af157ea9d4bd5998463f454b6ea2) | `JobApproved` [`0xe309ecc4…303362`](https://lasna.reactscan.net/tx/0xe309ecc4b4cf8d3f627e730caa2ed1e68abfc0441b41dbf9b395709d0e303362) | `release()` [`0x6c9ac383…c2f29a`](https://sepolia.etherscan.io/tx/0x6c9ac383abd4931b659802090a46c627851007c66b23f3813540059269c2f29a) | 12 s after approve |
| [#3](https://worklatch.xyz/#/job/3) | missed deadline, refunded | fund [`0x8917d271…c65344`](https://sepolia.etherscan.io/tx/0x8917d27108d537c973b98c3754bb90a1e6329c46f303374ba181ec65c9c65344) | Cron tick [`0x2594d428…8b8ab1`](https://lasna.reactscan.net/tx/0x2594d4287de9c94c3ac4902466510f83430d9f7d3cdb40718bacd8a9bd8b8ab1) | `refund()` [`0xa9512fdd…178e0f`](https://sepolia.etherscan.io/tx/0xa9512fdd7d40e6803fa3103a0b91d3eaddef3bd37ac0972941ceed1019178e0f) | 84 s after fund = 60 s window + 24 s |
| [#8](https://worklatch.xyz/#/job/8) | revision, then silent, paid | resubmit [`0x1560403e…8f08f5`](https://sepolia.etherscan.io/tx/0x1560403ef8c19d3023cb0c71754d4c4857d168bfee6ecce150433577108f08f5) | Cron tick [`0x516b4fac…5d8a7d`](https://lasna.reactscan.net/tx/0x516b4facec18a43b989ea73d1240455134376ebf3070fcac352851a26c5d8a7d) | `release()` [`0xdb9a8866…bd6188`](https://sepolia.etherscan.io/tx/0xdb9a88661f2e93454d3a20abacb0cb91bdf0b35bc32b69e50c1631b4babd6188) | 72 s after resubmit = 60 s window + 12 s |
| [#4](https://worklatch.xyz/#/job/4) | dispute, then agreed 50/50 split | dispute [`0x274d8ad9…165f1a`](https://sepolia.etherscan.io/tx/0x274d8ad9329bd1a03aa97b38174d9f1a486854bc388e9016b336d0771c165f1a) | none while disputed | `acceptSplit` [`0x9e01ceb5…49500e`](https://sepolia.etherscan.io/tx/0x9e01ceb5fedcddb25e5b540b9c74ffc5515e65c3479d60984dc339403849500e) (human, both parties) | still `Disputed` after the window; split 6 blocks later |
| [#9](https://worklatch.xyz/#/job/9) | two jobs at once, refunded | fund [`0xc5792b61…7353aa`](https://sepolia.etherscan.io/tx/0xc5792b613331a0439e9ccd61ba50b3dd419001a393dd0d8d7165c175687353aa) | Cron tick [`0xb7bc283a…b15715`](https://lasna.reactscan.net/tx/0xb7bc283a51b229c4174bda68b7af2132cfaf0a0fb8016a7b9166862a06b15715) | `refund()` [`0x2ffd3f4c…9802c2`](https://sepolia.etherscan.io/tx/0x2ffd3f4caf09212233bdf29386011b8c12112b066e4e4dcefea23761e49802c2) | 72 s after fund = 60 s window + 12 s |
| [#10](https://worklatch.xyz/#/job/10) | second of the pair, refunded | fund [`0xdc48989f…f61122`](https://sepolia.etherscan.io/tx/0xdc48989fb007d959f4596bb2d5f107d9b919201343178aa79f66258633f61122) | Cron tick [`0xfede0a0c…065c87`](https://lasna.reactscan.net/tx/0xfede0a0c112fd420d769e6335885add1dcb63c2566887fa90894ac2785065c87) | `refund()` [`0x4a9c91e7…c5904c`](https://sepolia.etherscan.io/tx/0x4a9c91e76356b41f8119270f880820356272ce04132daae144e28c319cc5904c) | 540 s after fund: Reactive was paused for lack of lREACT, see below |
| [#11](https://worklatch.xyz/#/job/11) | two jobs at once (clean rerun), refunded | fund [`0x7b37022e…61f40c`](https://sepolia.etherscan.io/tx/0x7b37022e666708c7b0f35864692265870e842a50be111b2161bb62492261f40c) | Cron tick [`0x0962d7e3…70471f`](https://lasna.reactscan.net/tx/0x0962d7e3e114e71e86b26e4112a8edff9265eeb49d708d038e4eecb58f70471f) | `refund()` [`0xd8b0b6cc…cd3b08`](https://sepolia.etherscan.io/tx/0xd8b0b6cc3374d7b5be54e80b9539c8b6fc403b6b9f55849b2667c17b78cd3b08) | 84 s after fund = 60 s window + 24 s |
| [#12](https://worklatch.xyz/#/job/12) | second of the pair, refunded | fund [`0xeaa7abed…73f3fd`](https://sepolia.etherscan.io/tx/0xeaa7abed04674dc909f093ccee62419c953a6058bba5e259703b50502a73f3fd) | Cron tick [`0xfde74456…1ddd86`](https://lasna.reactscan.net/tx/0xfde7445657f6c6dd17cda5e9be6310b94a7a2a8f640ca7b7c8c40d99e91ddd86) | `refund()` [`0x52d7159f…a88860`](https://sepolia.etherscan.io/tx/0x52d7159f23ad4117fae03086d8e4f8d134fc141ac016225ea8a7d27d53a88860) | 72 s after fund = 60 s window + 12 s |

**Job #8, revision.** Submit, then the client calls `requestRevision` [`0x8c503156…ecccfd`](https://sepolia.etherscan.io/tx/0x8c503156c2fd2b942502788565dc80df4ad28ac1443764c2796354d61becccfd) inside the review window instead of disputing. The job goes back to `Funded` with a fresh delivery deadline. On Lasna the `RevisionRequested` event re-armed the job from "pay at the review deadline" to "refund at the new delivery deadline" ([`0x9779ea2d…7f1747`](https://lasna.reactscan.net/tx/0x9779ea2d22c0e30e4ad24385d0692c9261f374b7db5b03e82f3397f3a57f1747), `Watching` with action Refund). The freelancer resubmitted, the client stayed silent, and Cron paid 12 s after the new review window closed. The four `Watching` events on Lasna for this job (fund, submit, revision, resubmit) show the timer following every step.

**Job #4, dispute and split.** Submit, dispute inside the window, then the freelancer proposed 50/50 with `proposeSplit` [`0x897bf6c8…47884b`](https://sepolia.etherscan.io/tx/0x897bf6c81c18c1426094b97a11848ddb1e0f8746f3c63dcdff167d1fd847884b) and the client accepted with `acceptSplit` [`0x9e01ceb5…49500e`](https://sepolia.etherscan.io/tx/0x9e01ceb5fedcddb25e5b540b9c74ffc5515e65c3479d60984dc339403849500e). One transaction paid the freelancer half minus the fee and returned the other half to the client (`JobSplit`, then `JobReleased` with reason `Split`). No arbiter, no admin.

**Jobs #11 and #12, two jobs at once (clean rerun).** After the reactive contract's reserve was topped up to about 1.46 lREACT we reran the parallel case. Both jobs were funded 24 s apart and were on the pending list together (job #12 was being watched before job #11's callback was requested); Cron refunded each one shortly after its own deadline, then unsubscribed. No fallback, no outage.

### What went wrong on v2

The reactive contract ran out of lREACT twice during the run. On Lasna each `react()` costs 0.01 to 0.02 lREACT, and Cron10 ticks about every 11 s while any job is pending, so a busy demo burns about 0.05 lREACT per minute. We had funded 0.4 lREACT, which lasted about 8 minutes. A reactive contract in debt processes nothing, and the events it misses are not replayed later. What that did, all visible on-chain:

- Reactive missed the dispute and the split of job #4 and the refund of job #9 (which happened in the short window before the second pause). After each top-up it kept asking to settle those jobs. The escrow refused every one (`CallbackIgnored`, nothing paid twice), and after `MAX_ATTEMPTS` the reactive contract emitted `GaveUp` and dropped them.
- Job #10 was refunded only after the top-up, 540 s after funding instead of about 72 s.
- Jobs #5, #6 and #7 were created while Reactive was paused, so it never saw them. A day after their deadlines (4 Dec, 20:5x UTC+7) a plain wallet called `fallbackSettle()` on each, the safety net doing its job: job #5 had been delivered, so it was paid to the freelancer (`JobReleased`, reason `Fallback`) [`0x104cecb6…f6f27d`](https://sepolia.etherscan.io/tx/0x104cecb6b3db81aa96d90274e71249f3715cb170a9d3ace16e3f0f9e04f6f27d); jobs #6 and #7 were never delivered, so the client was refunded (`JobRefunded`, `viaReactive = false`) [`0x50ff01a6…6809af`](https://sepolia.etherscan.io/tx/0x50ff01a63799e964fdf71c278364a67a043bca2a702fdb32558f6cdb4b6809af) and [`0x87aa34e0…d2df6e`](https://sepolia.etherscan.io/tx/0x87aa34e0ca2c5b1356146cd3665bbbb19742766f91006d793ae200fec9d2df6e). No v2 job is left open.

After the last top-up: 0 jobs pending, Cron unsubscribed, debt 0 on both sides.

What we would change: subscribe to `CallbackIgnored` and unwatch a job as soon as the escrow reports it settled; keep a reserve of lREACT in the contract and top it up from the escrow fee; use Cron100 outside live demos (10× cheaper, about 2 minutes of extra latency).

## v1 contracts

Every job run on the first (v1) pair of contracts, with the transaction on each chain and the timing measured from block timestamps. All jobs ran against the same two contracts; nothing was redeployed between runs.

| Contract | Chain | Address | Source |
|---|---|---|---|
| `WorkLatchEscrow` | Ethereum Sepolia (11155111) | [`0xff94A5F9CF0b0B0b77b62B625b1D243A5D29e667`](https://sepolia.etherscan.io/address/0xff94A5F9CF0b0B0b77b62B625b1D243A5D29e667) | verified, exact match ([Etherscan](https://sepolia.etherscan.io/address/0xff94A5F9CF0b0B0b77b62B625b1D243A5D29e667#code), Sourcify) |
| `WorkLatchReactive` | Reactive Lasna (5318007) | [`0x1959FD38Ff664169D204179fAA41F974BD546814`](https://lasna.reactscan.net/address/0x1959FD38Ff664169D204179fAA41F974BD546814) | verified, exact match ([Reactscan](https://lasna.reactscan.net/address/0x1959FD38Ff664169D204179fAA41F974BD546814?screen=verification), Sourcify) |

Settings used: Cron10 heartbeat, retry after 30 s, review window 60 s, delivery window 60 to 120 s, 0.001 ETH per job, callback gas limit 1 000 000.

### v1 summary

| Job | Branch | Last human tx (Sepolia) | Lasna `react()` that asked for the callback | Callback that settled it (Sepolia) | Timing |
|---|---|---|---|---|---|
| #1 | client silent, paid | submit [`0x4e365759…3cc067`](https://sepolia.etherscan.io/tx/0x4e3657591ec4d2be787827c342445d4f174fc81f4638080195415032743cc067) | Cron tick [`0x89853c80…de1e8f`](https://lasna.reactscan.net/tx/0x89853c808c7af0e429f16b38202e4287214a1bd29976c7163c1e578c7ade1e8f) | `release()` [`0x1695b8fb…09fd29`](https://sepolia.etherscan.io/tx/0x1695b8fbd793bde18ce4e0fdc24e748e52f3d88592fb8d0fea92d1c0de09fd29) | 72 s after submit = 60 s review window + 12 s |
| #2 | client approves, paid | approve [`0xafaf5306…c2fa14`](https://sepolia.etherscan.io/tx/0xafaf5306be7df1be0e03b9918a097cf651123767e5598653ea78ff3469c2fa14) | `JobApproved` [`0x487183d9…a12335`](https://lasna.reactscan.net/tx/0x487183d9e800e946c1cca605d085e859c273c304508e8fa2fbd32ea68aa12335) | `release()` [`0x69b6c89a…e2f52a`](https://sepolia.etherscan.io/tx/0x69b6c89a076b1815f69e98e0b152d09e7cebd9fb5a71c056135591f732e2f52a) | 12 s after approve (next Sepolia block) |
| #3 | missed deadline, refunded | fund [`0xaa80e018…207e82`](https://sepolia.etherscan.io/tx/0xaa80e018634343a28ea7507a6441f5b0b1cd1d21ab2f41cb6e5fbfe7cc207e82) | Cron tick [`0x69d1ef35…9d8d5e`](https://lasna.reactscan.net/tx/0x69d1ef35d92ba3572836281dc9e4b66fdb971a587465cc18a3c67fb04c9d8d5e) | `refund()` [`0xac6919f4…083c46`](https://sepolia.etherscan.io/tx/0xac6919f4e84f3a01495389f344d5e8081c7e6b1c47a1fed3874b064cee083c46) | 84 s after fund = 60 s delivery window + 24 s |
| #4 | client disputes, nothing paid | dispute [`0x789db9d1…f7ec0b`](https://sepolia.etherscan.io/tx/0x789db9d14d5c073fe7e60caec0a685e3328b20f5fe0b0d2299c9af3390f7ec0b) | `JobDisputed`, stops watching [`0x2fcd6e58…dbf758`](https://lasna.reactscan.net/tx/0x2fcd6e58614aca7b26ee52925efec2feec144448fe02790b771a8ef99edbf758) | none, by design | still `Disputed` 48 s after the review window closed; 0 `JobReleased` events |
| #5 | two jobs pending at once, both refunded | fund [`0x8bd8608e…48ccc8`](https://sepolia.etherscan.io/tx/0x8bd8608e7fb4eaaa9da552c989270d462bbf6cf02b37bc735029d2933c48ccc8) | Cron tick [`0x74837067…380a62`](https://lasna.reactscan.net/tx/0x74837067befa007778ef06fc82258b8d87c9c25bb26132a3fc8355dcf4380a62) | `refund()` [`0x1e60fcf7…e2e272`](https://sepolia.etherscan.io/tx/0x1e60fcf7ba483681258b47cbf8932096bfa96a7909a82bb9dba26b3cc2e2e272) | 12 s after its deadline |
| #6 | (same, second job) | fund [`0xb0d2ff65…082379`](https://sepolia.etherscan.io/tx/0xb0d2ff6567e7a2229b2874dca046c5ca8fc28abee4ba73a0eacbd56bf7082379) | Cron tick [`0xcbb601b4…57d7f8`](https://lasna.reactscan.net/tx/0xcbb601b4ab57ff2c708dfe7c8b3e5baec0e4ca57bad7f478f1c7e70a2457d7f8) | `refund()` [`0xc399eebb…3218fb`](https://sepolia.etherscan.io/tx/0xc399eebb1cb31376e012766bc3f1c81415160a5da8a576577b2c4f18553218fb) | 12 s after its deadline |

Every callback above was sent by the Sepolia callback proxy `0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4` with our reactive contract as the authenticated sender; `JobRefunded.viaReactive` is `true` for jobs 3, 5 and 6. Reactscan lists 5 callbacks for the reactive contract: jobs 1, 2, 3, 5 and 6.

### v1 notes per job

**Job #2, approve.** `JobApproved` is itself the trigger, so no Cron tick is involved: the `react()` that handled the event requested `release()` in the same transaction, and the freelancer was paid in the next Sepolia block. Full chain: create, fund [`0x3fc690d9…e0a322`](https://sepolia.etherscan.io/tx/0x3fc690d9f34e3dbda900fb2b9051864bb41ad9cf22c5575af9c129bac2e0a322), submit [`0xad47f184…feb38b`](https://sepolia.etherscan.io/tx/0xad47f184de3876d993bb6b28ad420c4c43953da837114a25355914623efeb38b), approve, release.

**Job #3, missed deadline.** The freelancer never submits. No event happens when a deadline passes, so the reactive contract listens to the Cron heartbeat while a job is pending and requested `refund()` on the first tick after the deadline.

**Job #4, dispute.** Submit [`0x03d58853…c3c798`](https://sepolia.etherscan.io/tx/0x03d5885313a45bf6868b8d27d03153d4aef6f665aaa0a37ae6151bf85ec3c798), then the client disputes inside the review window. The reactive contract handles `JobDisputed` by dropping the job from its watch list (Lasna tx above), so no tick ever asks to pay it. After the window closed the job was still `Disputed` with the funds locked. Then the freelancer conceded with `refundDisputed` [`0xd562c835…9479d1`](https://sepolia.etherscan.io/tx/0xd562c835a8388890d5791850c4b256fc0f16ba3a0b14cd4c5c3514a2519479d1) and the client got the money back. There is no arbiter; one side has to give in.

**Jobs #5 and #6, two at once.** Both were funded 24 s apart and left without delivery. Both were on the reactive contract's pending list at the same time; Cron stayed subscribed until the second one settled and then unsubscribed. Each was refunded 12 s after its own deadline.

**Job #1 and the first deployment.** An earlier deployment used a 300 000 gas limit for callbacks. Every callback arrived but reverted out of gas because the proxy forwarded only about 57 000 gas to `release()`. Example: [`0x846b95f3…3eb11b89`](https://sepolia.etherscan.io/tx/0x846b95f3055520c0aedb3aa99b61603a44d0efaebdc408471a3200083eb11b89). The current contracts use 1 000 000, and `test/GasBudget.t.sol` reproduces the failure.

## Reproduce

```bash
BRANCH=approve ./scripts/demo.sh     # or silent, refund, dispute
./scripts/judge-run.sh               # every branch + two parallel jobs + source verification
./scripts/proof.sh <jobId>           # the chain for any existing job, plus rnk_getCallBackLogs
```

The same chain for the current (v2) jobs is shown live on each job page and on [worklatch.xyz/#/judge](https://worklatch.xyz/#/judge).
