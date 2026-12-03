# Transactions

Every WorkLatch job run on testnet, with the transaction on each chain and the timing measured from block timestamps. All jobs ran against the same two contracts; nothing was redeployed between runs.

| Contract | Chain | Address | Source |
|---|---|---|---|
| `WorkLatchEscrow` | Ethereum Sepolia (11155111) | [`0xff94A5F9CF0b0B0b77b62B625b1D243A5D29e667`](https://sepolia.etherscan.io/address/0xff94A5F9CF0b0B0b77b62B625b1D243A5D29e667) | verified, exact match ([Etherscan](https://sepolia.etherscan.io/address/0xff94A5F9CF0b0B0b77b62B625b1D243A5D29e667#code), Sourcify) |
| `WorkLatchReactive` | Reactive Lasna (5318007) | [`0x1959FD38Ff664169D204179fAA41F974BD546814`](https://lasna.reactscan.net/address/0x1959FD38Ff664169D204179fAA41F974BD546814) | verified, exact match ([Reactscan](https://lasna.reactscan.net/address/0x1959FD38Ff664169D204179fAA41F974BD546814?screen=verification), Sourcify) |

Settings used: Cron10 heartbeat, retry after 30 s, review window 60 s, delivery window 60 to 120 s, 0.001 ETH per job, callback gas limit 1 000 000.

## Summary

| Job | Branch | Last human tx (Sepolia) | Lasna `react()` that asked for the callback | Callback that settled it (Sepolia) | Timing |
|---|---|---|---|---|---|
| [#1](https://worklatch.xyz/#/job/1) | client silent, paid | submit [`0x4e365759…3cc067`](https://sepolia.etherscan.io/tx/0x4e3657591ec4d2be787827c342445d4f174fc81f4638080195415032743cc067) | Cron tick [`0x89853c80…de1e8f`](https://lasna.reactscan.net/tx/0x89853c808c7af0e429f16b38202e4287214a1bd29976c7163c1e578c7ade1e8f) | `release()` [`0x1695b8fb…09fd29`](https://sepolia.etherscan.io/tx/0x1695b8fbd793bde18ce4e0fdc24e748e52f3d88592fb8d0fea92d1c0de09fd29) | 72 s after submit = 60 s review window + 12 s |
| [#2](https://worklatch.xyz/#/job/2) | client approves, paid | approve [`0xafaf5306…c2fa14`](https://sepolia.etherscan.io/tx/0xafaf5306be7df1be0e03b9918a097cf651123767e5598653ea78ff3469c2fa14) | `JobApproved` [`0x487183d9…a12335`](https://lasna.reactscan.net/tx/0x487183d9e800e946c1cca605d085e859c273c304508e8fa2fbd32ea68aa12335) | `release()` [`0x69b6c89a…e2f52a`](https://sepolia.etherscan.io/tx/0x69b6c89a076b1815f69e98e0b152d09e7cebd9fb5a71c056135591f732e2f52a) | 12 s after approve (next Sepolia block) |
| [#3](https://worklatch.xyz/#/job/3) | missed deadline, refunded | fund [`0xaa80e018…207e82`](https://sepolia.etherscan.io/tx/0xaa80e018634343a28ea7507a6441f5b0b1cd1d21ab2f41cb6e5fbfe7cc207e82) | Cron tick [`0x69d1ef35…9d8d5e`](https://lasna.reactscan.net/tx/0x69d1ef35d92ba3572836281dc9e4b66fdb971a587465cc18a3c67fb04c9d8d5e) | `refund()` [`0xac6919f4…083c46`](https://sepolia.etherscan.io/tx/0xac6919f4e84f3a01495389f344d5e8081c7e6b1c47a1fed3874b064cee083c46) | 84 s after fund = 60 s delivery window + 24 s |
| [#4](https://worklatch.xyz/#/job/4) | client disputes, nothing paid | dispute [`0x789db9d1…f7ec0b`](https://sepolia.etherscan.io/tx/0x789db9d14d5c073fe7e60caec0a685e3328b20f5fe0b0d2299c9af3390f7ec0b) | `JobDisputed`, stops watching [`0x2fcd6e58…dbf758`](https://lasna.reactscan.net/tx/0x2fcd6e58614aca7b26ee52925efec2feec144448fe02790b771a8ef99edbf758) | none, by design | still `Disputed` 48 s after the review window closed; 0 `JobReleased` events |
| [#5](https://worklatch.xyz/#/job/5) | two jobs pending at once, both refunded | fund [`0x8bd8608e…48ccc8`](https://sepolia.etherscan.io/tx/0x8bd8608e7fb4eaaa9da552c989270d462bbf6cf02b37bc735029d2933c48ccc8) | Cron tick [`0x74837067…380a62`](https://lasna.reactscan.net/tx/0x74837067befa007778ef06fc82258b8d87c9c25bb26132a3fc8355dcf4380a62) | `refund()` [`0x1e60fcf7…e2e272`](https://sepolia.etherscan.io/tx/0x1e60fcf7ba483681258b47cbf8932096bfa96a7909a82bb9dba26b3cc2e2e272) | 12 s after its deadline |
| [#6](https://worklatch.xyz/#/job/6) | (same, second job) | fund [`0xb0d2ff65…082379`](https://sepolia.etherscan.io/tx/0xb0d2ff6567e7a2229b2874dca046c5ca8fc28abee4ba73a0eacbd56bf7082379) | Cron tick [`0xcbb601b4…57d7f8`](https://lasna.reactscan.net/tx/0xcbb601b4ab57ff2c708dfe7c8b3e5baec0e4ca57bad7f478f1c7e70a2457d7f8) | `refund()` [`0xc399eebb…3218fb`](https://sepolia.etherscan.io/tx/0xc399eebb1cb31376e012766bc3f1c81415160a5da8a576577b2c4f18553218fb) | 12 s after its deadline |

Every callback above was sent by the Sepolia callback proxy `0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4` with our reactive contract as the authenticated sender; `JobRefunded.viaReactive` is `true` for jobs 3, 5 and 6. Reactscan lists 5 callbacks for the reactive contract: jobs 1, 2, 3, 5 and 6.

## Notes per job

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

The same chain is shown live on each job page and on [worklatch.xyz/#/judge](https://worklatch.xyz/#/judge).
