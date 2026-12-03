# /brag-slim plan: WorkLatch

**What it is:** a job escrow that pays itself. The freelancer sends one link, the client funds it once, and Reactive Network releases the money when the review window closes, refunds it when the deadline is missed, and blocks it when the client disputes.
**Who for:** freelancers who are tired of chasing clients for payment, and clients who want their money back if nothing is delivered.
**Sets it apart:** nobody clicks "claim". A deadline passing is enough; Reactive's Cron heartbeat notices it and calls the escrow back across chains.
**Most impressive claim:** a silent client still pays, with three real transactions on two chains to prove it.
**Visual hook:** the brass latch on a dark stage, where a light from the Reactive node opens it and the coin flies to the freelancer.
**Real UI shown:** the app's own `Latch3D` component in demo mode, the real `Fork` diagram with coins flowing, and the job page's on-chain proof list with the real job #1 transactions.
**Tone:** `polished`, with a single dry hook line. Serious product, one wink.
**Share caption:** "Your client went quiet. You still got paid. WorkLatch: an escrow that pays itself, built on Reactive Network."

## Format

Landscape 1920×1080, 30 fps, 21 s. 120 BPM, 4/4, one beat = 0.5 s, one bar = 2 s. Every cut lands on a beat.

## Storyboard

| # | Time | Scene | On screen | Transition in |
|---|---|---|---|---|
| 1 | 0.0–3.0 | Hook | Paper + grid backdrop. "Your client went quiet." settles by 0.6 s, holds; "You still got paid." lands at 1.2 s, holds to 3.0 s. | cold open |
| 2 | 3.0–10.0 | Reveal | Full-bleed dark stage, the real 3D latch. It has been running under the hook since 0.3 s: at 3.0 s it is locked ("The client funds it once. The latch closes."), the review ring runs down from 3.8 s, Reactive's pulse leaves the node at 7.2 s and lands at **8.0 s**, the bolt opens and the coin lands on the freelancer pad at ~9.4 s. Its own caption is the narration. | dip through dark |
| 3 | 10.0–13.5 | Highlight 1 | "Four ways out. None need a button." over the real fork diagram, coins flowing to Approved and Silent, a red lock to Disputed. | dip through paper |
| 4 | 13.5–17.0 | Highlight 2 | "Every step is on-chain." The proof list from job #1 builds step by step on beats (14.0, 14.5, 15.0): Sepolia tx, Lasna `react()`, callback "paid", `rnk_getCallBackLogs` verified. | dip through paper |
| 5 | 17.0–21.0 | Outro | Logo mark, "WorkLatch", "Escrow that pays itself.", "Built on Reactive Network". Holds settled from 17.8 s. | dip through dark |

Durations: 3 + 7 + 3.5 + 3.5 + 4 = 21 s.

## Music

Original, synthesized: A minor, 120 BPM. Bars 1–2 (hook) soft pad and a ticking hat, the tension of waiting. Downbeat at 3.0 s brings kick and bass. Bell arpeggio lands on the pulse arrival at 8.0 s. Groove through the highlights, soft ticks on the proof steps. At 17.0 s the progression resolves to C major and rings out to 21 s. Soft filtered whooshes end exactly on each cut.

## Data

Only public on-chain data from the live testnet deployment. No keys, no personal data.
