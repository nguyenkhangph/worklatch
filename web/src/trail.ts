import { decodeEventLog, pad, toHex, type Abi, type Hash, type Hex } from "viem";
import { escrowAbi, reactiveAbi, type Ctx } from "./chain";

/** One decoded log on either chain. */
export type Ev = {
  chain: "dest" | "rnk";
  name: string;
  args: Record<string, unknown>;
  tx: Hash;
  block: bigint;
  logIndex: number;
};

export type CallbackProof = { block: bigint; ok: boolean | null; detail: string };

const CHUNK_DEST = 9_000n; // Base Sepolia: 200 ms blocks, ~30 min per chunk
const CHUNK_RNK = 9_000n; // Lasna ~1 s blocks, Reactive mainnet ~0.8 s
const MAX_BACK_CHUNKS = 160;

type RawLog = { topics: Hex[]; data: Hex; transactionHash: Hash; blockNumber: Hex; logIndex: Hex };

/**
 * Collects every escrow log (destination chain) and every reactive-contract log (Lasna)
 * for one job, incrementally. Both contracts index jobId as topic1, so one topic filter
 * per chain is enough.
 */
export class Trail {
  events: Ev[] = [];
  proofs = new Map<string, CallbackProof>();
  private destNext?: bigint;
  private createdBlock?: bigint;
  private rnkNext?: bigint;
  private topic: Hex;
  private key: string;

  constructor(private ctx: Ctx, jobId: bigint) {
    this.topic = pad(toHex(jobId), { size: 32 });
    this.key = `wl:${ctx.cfg.escrow}:${jobId}`;
  }

  /** Destination chain first: terms and the client/freelancer steps show up quickly. */
  async refreshDest(): Promise<void> {
    const { dest, cfg } = this.ctx;
    if (this.destNext === undefined) {
      this.createdBlock = await this.findCreatedBlock();
      this.destNext = this.createdBlock;
    }
    const destHead = await dest.getBlockNumber();
    await this.scan("dest", cfg.escrow, escrowAbi, this.destNext, destHead, CHUNK_DEST);
    this.destNext = destHead + 1n;
    this.sort();
  }

  /** Then Lasna: react() transactions, callback requests and rnk_getCallBackLogs. */
  async refreshRnk(): Promise<void> {
    const { rnk, cfg } = this.ctx;
    if (this.createdBlock === undefined) return;
    if (this.rnkNext === undefined) this.rnkNext = await this.estimateRnkStart();
    const rnkHead = await rnk.getBlockNumber();
    await this.scan("rnk", cfg.reactive, reactiveAbi, this.rnkNext, rnkHead, CHUNK_RNK);
    this.rnkNext = rnkHead + 1n;
    await this.verifyCallbacks();
    this.sort();
  }

  async refresh(): Promise<void> {
    await this.refreshDest();
    await this.refreshRnk();
  }

  private sort() {
    this.events.sort((a, b) => (a.block === b.block ? a.logIndex - b.logIndex : a.block < b.block ? -1 : 1));
  }

  private async scan(chain: "dest" | "rnk", address: string, abi: Abi, from: bigint, to: bigint, step: bigint) {
    const client = chain === "dest" ? this.ctx.dest : this.ctx.rnk;
    const ranges: [bigint, bigint][] = [];
    for (let a = from; a <= to; a += step) ranges.push([a, a + step - 1n > to ? to : a + step - 1n]);
    const all: RawLog[] = [];
    // a few chunks at a time: fast catch-up without tripping public RPC rate limits
    for (let i = 0; i < ranges.length; i += 4) {
      const batch = await Promise.all(
        ranges.slice(i, i + 4).map(([a, b]) =>
          client.request({
            method: "eth_getLogs",
            params: [{ address: address as Hex, fromBlock: toHex(a), toBlock: toHex(b), topics: [null, this.topic] }],
          } as never) as Promise<RawLog[]>,
        ),
      );
      batch.forEach((l) => all.push(...l));
    }
    {
      const logs = all;
      for (const l of logs) {
        try {
          const d = decodeEventLog({ abi, data: l.data, topics: l.topics as [Hex, ...Hex[]] });
          const ev: Ev = {
            chain,
            name: String(d.eventName),
            args: (d.args ?? {}) as Record<string, unknown>,
            tx: l.transactionHash,
            block: BigInt(l.blockNumber),
            logIndex: Number(l.logIndex),
          };
          if (!this.events.some((e) => e.tx === ev.tx && e.logIndex === ev.logIndex && e.chain === chain)) this.events.push(ev);
        } catch {
          /* not ours */
        }
      }
    }
  }

  /** Walk back from head until the JobCreated log for this job is found. Cached per browser. */
  private async findCreatedBlock(): Promise<bigint> {
    const cached = safeGet(this.key + ":created");
    if (cached) return BigInt(cached);
    const { dest, cfg } = this.ctx;
    const head = await dest.getBlockNumber();
    let to = head;
    for (let i = 0; i < MAX_BACK_CHUNKS && to > 0n; i++) {
      const from = to > CHUNK_DEST ? to - CHUNK_DEST + 1n : 0n;
      const logs = (await dest.request({
        method: "eth_getLogs",
        params: [{ address: cfg.escrow, fromBlock: toHex(from), toBlock: toHex(to), topics: [null, this.topic] }],
      } as never)) as RawLog[];
      if (logs.length) {
        const first = logs.reduce((m, l) => (BigInt(l.blockNumber) < m ? BigInt(l.blockNumber) : m), BigInt(logs[0].blockNumber));
        // keep scanning back only while this chunk still contains the job (JobCreated may be earlier)
        const created = logs.find((l) => {
          try {
            return decodeEventLog({ abi: escrowAbi, data: l.data, topics: l.topics as [Hex, ...Hex[]] }).eventName === "JobCreated";
          } catch {
            return false;
          }
        });
        if (created) {
          safeSet(this.key + ":created", BigInt(created.blockNumber).toString());
          return BigInt(created.blockNumber);
        }
        to = first - 1n;
        continue;
      }
      to = from - 1n;
    }
    return head > CHUNK_DEST ? head - CHUNK_DEST : 0n;
  }

  /** Map the destination timestamp of job creation onto a Reactive block, with margin. The
   *  Reactive block time is measured (Lasna ~1 s, mainnet ~0.8 s), not assumed. */
  private async estimateRnkStart(): Promise<bigint> {
    const ck = this.key + ":rnk2";
    const cached = safeGet(ck);
    if (cached) return BigInt(cached);
    const { dest, rnk } = this.ctx;
    const created = await dest.getBlock({ blockNumber: this.createdBlock! });
    const head = await rnk.getBlock();
    const SAMPLE = 20_000n;
    const past = await rnk.getBlock({ blockNumber: head.number > SAMPLE ? head.number - SAMPLE : 0n });
    const secPerBlock = Math.max(0.2, Number(head.timestamp - past.timestamp) / Number(head.number - past.number || 1n));
    const lag = Math.max(0, Number(head.timestamp - created.timestamp));
    const back = BigInt(Math.ceil((lag / secPerBlock) * 1.15) + 300);
    const start = head.number > back ? head.number - back : 0n;
    safeSet(ck, start.toString());
    return start;
  }

  /** rnk_getCallBackLogs on every Lasna block that requested a callback for this job. */
  private async verifyCallbacks() {
    const want = this.ctx.cfg.escrow.toLowerCase().slice(2);
    for (const e of this.events) {
      if (e.chain !== "rnk" || e.name !== "CallbackRequested") continue;
      const k = e.block.toString();
      if (this.proofs.get(k)?.ok) continue;
      try {
        const res = await fetch(this.ctx.cfg.lasnaRpc, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "rnk_getCallBackLogs", params: [Number(e.block)] }),
        });
        const j = await res.json();
        if (j.error) {
          this.proofs.set(k, { block: e.block, ok: null, detail: `rnk_getCallBackLogs not available on this RPC (${j.error.message ?? "error"})` });
          continue;
        }
        const text = JSON.stringify(j.result ?? j.error ?? null).toLowerCase();
        const ok = text.includes(want);
        const n = Array.isArray(j.result) ? j.result.length : 0;
        this.proofs.set(k, {
          block: e.block,
          ok,
          detail: ok ? `${n} reactive tx with callbacks in block, one targets the escrow` : "no callback to the escrow in this block yet",
        });
      } catch (err) {
        this.proofs.set(k, { block: e.block, ok: null, detail: `RPC unreachable from browser (${(err as Error).message})` });
      }
    }
  }
}

function safeGet(k: string) {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function safeSet(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* storage unavailable */
  }
}

/** Build the human proof chain: every escrow event paired with the Lasna react() tx that saw it. */
export type Link = {
  label: string;
  origin?: Ev; // destination-chain event that started this step
  react?: Ev; // Lasna react() tx
  callback?: Ev; // destination-chain tx executed by the callback proxy
  proof?: CallbackProof;
  cron?: boolean; // triggered by the Lasna Cron heartbeat, not by a destination tx
  noReact?: boolean; // a step Reactive does not need to see (e.g. a split offer)
};

export function buildLinks(t: Trail): Link[] {
  const dest = t.events.filter((e) => e.chain === "dest");
  const rnk = t.events.filter((e) => e.chain === "rnk");
  const byOrigin = (tx: Hash) =>
    rnk.find(
      (r) =>
        (r.name === "Watching" || r.name === "Unwatched") &&
        BigInt(r.args.originTx as bigint) === BigInt(tx),
    );
  const out: Link[] = [];
  const names: Record<string, string> = {
    JobFunded: "Client funded",
    DeliverableSubmitted: "Work submitted",
    JobApproved: "Client approved",
    JobDisputed: "Client disputed",
    RevisionRequested: "Client asked for changes, delivery clock restarted",
    SplitProposed: "Split offered",
    JobSplit: "Dispute settled by an agreed split",
  };
  const reqTx = new Set(rnk.filter((r) => r.name === "CallbackRequested").map((r) => r.tx));
  for (const d of dest) {
    if (!names[d.name]) continue;
    const react = byOrigin(d.tx);
    if (react && reqTx.has(react.tx)) continue; // shown below as the callback request it triggered
    out.push({ label: names[d.name], origin: d, react, noReact: d.name === "SplitProposed" });
  }
  // callbacks: Nth request ↔ Nth callback-executed escrow event
  const reqs = rnk.filter((r) => r.name === "CallbackRequested");
  const cbs = dest.filter((d) => d.name === "JobReleased" || d.name === "JobRefunded" || d.name === "CallbackIgnored")
    .filter((d) => d.name !== "JobRefunded" || d.args.viaReactive === true)
    .filter((d) => d.name !== "JobReleased" || Number(d.args.reason) <= 1);
  reqs.forEach((r, i) => {
    const action = Number(r.args.action) === 1 ? "refund" : "release";
    const trigger = BigInt(r.args.reactOriginTx as bigint);
    const fromOrigin = dest.find((d) => BigInt(d.tx) === trigger);
    out.push({
      label: fromOrigin
        ? `Client approved, Reactive requested ${action}${Number(r.args.attempt) > 1 ? ` (attempt ${r.args.attempt})` : ""}`
        : `Deadline reached, Reactive requested ${action} on a Cron tick${Number(r.args.attempt) > 1 ? ` (attempt ${r.args.attempt})` : ""}`,
      cron: !fromOrigin,
      origin: fromOrigin,
      react: r,
      callback: cbs[i],
      proof: t.proofs.get(r.block.toString()),
    });
  });
  return out;
}
