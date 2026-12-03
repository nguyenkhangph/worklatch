import { useEffect, useMemo, useState } from "react";
import { formatEther, keccak256, toBytes } from "viem";
import { type Ctx, type Job, explorerAddr, explorerTx, readJob, short } from "./chain";
import { Trail, type Ev } from "./trail";

/** A settlement receipt for one job: what was agreed, what was delivered, how and when it
 *  settled, with every transaction linked. Printable; everything is read from the chain. */
const REASON = ["approved by the client", "review window ended with no objection", "client conceded the dispute", "fallback after a Reactive outage", "split agreed by both sides"];

export default function Receipt({ ctx, id }: { ctx: Ctx; id: bigint }) {
  const [job, setJob] = useState<Job>();
  const [events, setEvents] = useState<Ev[]>([]);
  const [times, setTimes] = useState<Record<string, number>>({});
  const [terms, setTerms] = useState<string>();
  const [err, setErr] = useState<string>();
  const [fileCheck, setFileCheck] = useState<{ name: string; ok: boolean }>();
  const trail = useMemo(() => new Trail(ctx, id), [ctx, id]);

  useEffect(() => {
    (async () => {
      try {
        const j = await readJob(ctx, id);
        setJob(j);
        if (j.status === "None") return;
        await trail.refreshDest();
        await trail.refreshRnk().catch(() => undefined);
        const evs = [...trail.events];
        setEvents(evs);
        setTerms(evs.find((e) => e.name === "JobCreated")?.args.terms as string | undefined);
        const blocks = [...new Set(evs.filter((e) => e.chain === "dest").map((e) => e.block))];
        const ts = await Promise.all(blocks.map((b) => ctx.dest.getBlock({ blockNumber: b }).then((x) => [b.toString(), Number(x.timestamp)] as const)));
        setTimes(Object.fromEntries(ts));
      } catch (e) {
        setErr((e as Error).message.split("\n")[0]);
      }
    })();
  }, [ctx, id, trail]);

  if (err) return <p className="notice bad">{err}</p>;
  if (!job) return <p className="muted">Loading receipt for job #{id.toString()}…</p>;
  if (job.status === "None") return <p className="notice">Job #{id.toString()} does not exist on this escrow.</p>;

  const d = ctx.cfg.destChainId;
  const sym = ctx.destChain.nativeCurrency.symbol;
  const dest = events.filter((e) => e.chain === "dest");
  const first = (n: string) => dest.find((e) => e.name === n);
  const last = (n: string) => [...dest].reverse().find((e) => e.name === n);
  const released = last("JobReleased");
  const refunded = last("JobRefunded");
  const split = last("JobSplit");
  const byReactive = (released && Number(released.args.reason) <= 1) || (refunded && !!refunded.args.viaReactive);
  const lastReq = [...events].reverse().find((e) => e.chain === "rnk" && e.name === "CallbackRequested");
  const settledBy = released
    ? `Freelancer paid: ${REASON[Number(released.args.reason)] ?? "released"}`
    : refunded
      ? refunded.args.viaReactive ? "Client refunded by Reactive: nothing was delivered in time" : "Client refunded: the freelancer gave up the dispute"
      : null;
  const when = (e?: Ev) => (e && times[e.block.toString()] ? new Date(times[e.block.toString()] * 1000).toUTCString().replace("GMT", "UTC") : "");

  const rows: { label: string; e?: Ev }[] = [
    { label: "Job created", e: first("JobCreated") },
    { label: "Client funded", e: first("JobFunded") },
    ...dest.filter((e) => e.name === "RevisionRequested").map((e, i) => ({ label: `Changes requested (${i + 1})`, e })),
    { label: "Work submitted (last)", e: last("DeliverableSubmitted") },
    { label: "Client approved", e: first("JobApproved") },
    { label: "Client disputed", e: first("JobDisputed") },
    { label: split ? "Split accepted" : "Settled", e: released ?? refunded },
  ].filter((r) => r.e);

  async function check(f: File) {
    const h = keccak256(new Uint8Array(await f.arrayBuffer()));
    setFileCheck({ name: f.name, ok: h.toLowerCase() === job!.workHash.toLowerCase() });
  }

  return (
    <main className="receipt">
      <section className="panel">
        <div className="rc-head">
          <div>
            <p className="muted">WorkLatch receipt</p>
            <h1>Job #{id.toString()}</h1>
          </div>
          <button className="ghost noprint" onClick={() => window.print()}>Print or save as PDF</button>
        </div>

        <div className="rc-amount">
          <b>{formatEther(job.amount)} {sym}</b>
          <span className={`pill ${job.status === "Released" || job.status === "Refunded" ? "good" : ""}`}>{job.status}</span>
        </div>
        {settledBy && <p className="rc-outcome">{settledBy}{split ? `: ${Number(split.args.freelancerBps) / 100}% to the freelancer, the rest back to the client` : ""}.</p>}

        <dl className="facts">
          <dt>Freelancer</dt><dd><a href={explorerAddr(d, job.freelancer)} target="_blank" rel="noreferrer"><code>{job.freelancer}</code></a></dd>
          <dt>Client</dt><dd><a href={explorerAddr(d, job.client)} target="_blank" rel="noreferrer"><code>{job.client}</code></a></dd>
          {released && <><dt>Paid to freelancer</dt><dd>{formatEther(released.args.payout as bigint)} {sym} (fee {formatEther(released.args.fee as bigint)} {sym})</dd></>}
          {split && <><dt>Returned to client</dt><dd>{formatEther(split.args.toClient as bigint)} {sym}</dd></>}
          {refunded && <><dt>Refunded to client</dt><dd>{formatEther(refunded.args.amount as bigint)} {sym}</dd></>}
          <dt>Terms</dt><dd>{terms ?? "…"}<br /><small className="muted">keccak256 <code>{job.termsHash}</code>{terms && keccak256(toBytes(terms)) === job.termsHash ? " (matches the text above)" : ""}</small></dd>
          <dt>Delivered work</dt><dd>{/^0x0+$/.test(job.workHash) ? "nothing submitted" : <code>{job.workHash}</code>}</dd>
          <dt>Escrow</dt><dd><a href={explorerAddr(d, ctx.cfg.escrow)} target="_blank" rel="noreferrer"><code>{short(ctx.cfg.escrow, 10)}</code></a> on {ctx.destChain.name}</dd>
        </dl>

        {!/^0x0+$/.test(job.workHash) && (
          <label className="rc-check noprint">
            <input type="file" onChange={(e) => e.target.files?.[0] && check(e.target.files[0])} />
            <span>Drop the file you received to check it is the one on this receipt</span>
            {fileCheck && <b className={fileCheck.ok ? "ok" : "bad"}>{fileCheck.name}: {fileCheck.ok ? "matches the delivered hash" : "does NOT match the delivered hash"}</b>}
          </label>
        )}
      </section>

      <section className="panel">
        <h2>Timeline</h2>
        <table className="runs">
          <thead><tr><th>Step</th><th>Time</th><th>Transaction ({ctx.destChain.name})</th><th>Reactive (Lasna)</th></tr></thead>
          <tbody>
            {rows.map((r) => {
              const lasna = r.label === "Settled" && byReactive ? lastReq : undefined;
              return (
                <tr key={r.label + r.e!.tx}>
                  <td>{r.label}</td>
                  <td>{when(r.e)}</td>
                  <td><a href={explorerTx(d, r.e!.tx)} target="_blank" rel="noreferrer"><code>{short(r.e!.tx, 10)}</code></a></td>
                  <td>{lasna ? <a href={explorerTx(5318007, lasna.tx)} target="_blank" rel="noreferrer"><code>{short(lasna.tx, 10)}</code></a> : <span className="muted">–</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="muted small">Read live from the escrow and the reactive contract. <a href={`#/job/${id}`}>Open the job page</a>.</p>
      </section>
    </main>
  );
}
