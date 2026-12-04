import { useEffect, useState } from "react";
import { type Ctx, type Job, explorerAddr, explorerTx, fmtMoney, mainnetReady, NET, netHref, readJob, short } from "./chain";

type Run = {
  branch: string;
  job: number;
  what: string;
  origin?: string;
  react?: string;
  callback?: string;
  extra?: { label: string; tx: string; r?: boolean }[]; // r: tx on the Reactive chain
  latency?: string;
};
type Runs = { updated: string; runs: Run[] };

const REPO = "https://github.com/nguyenkhangph/worklatch";
const VIDEO = "https://youtu.be/cLb3QLiSz_Y";

/** One screen for reviewers: contracts, every branch run on testnet with its transactions,
 *  and the live status of each of those jobs read from the chain right now. */
export default function Judge({ ctx }: { ctx: Ctx }) {
  const [data, setData] = useState<Runs>();
  const [jobs, setJobs] = useState<Record<number, Job>>({});
  const d = ctx.cfg.destChainId;
  const [hasMainnet, setHasMainnet] = useState(false);
  useEffect(() => void mainnetReady.then(setHasMainnet), []);

  useEffect(() => {
    fetch(NET === "mainnet" ? "./runs.mainnet.json" : "./runs.json", { cache: "no-store" })
      .then((r) => r.json())
      .then((r: Runs) => {
        setData(r);
        const ids = [...new Set(r.runs.map((x) => x.job))];
        Promise.all(ids.map((id) => readJob(ctx, BigInt(id)).then((j) => [id, j] as const).catch(() => undefined))).then((all) =>
          setJobs(Object.fromEntries(all.filter(Boolean) as (readonly [number, Job])[])),
        );
      })
      .catch(() => setData({ updated: "", runs: [] }));
  }, [ctx]);

  const tx = (chain: number, h?: string) =>
    h ? (
      <a href={explorerTx(chain, h)} target="_blank" rel="noreferrer"><code>{short(h, 8)}</code></a>
    ) : (
      <span className="muted">none</span>
    );

  return (
    <main className="judge">
      <section className="panel">
        <h1>For judges</h1>
        <p>
          WorkLatch settles freelance jobs without anyone pressing a button after funding. The escrow lives on{" "}
          {ctx.destChain.name}; a reactive contract on {ctx.rName} watches it and calls back to pay, refund or hold. Everything below is
          read from the chain or links to an explorer.
        </p>
        <dl className="facts">
          <dt>Escrow ({ctx.destChain.name})</dt>
          <dd>
            <a href={explorerAddr(d, ctx.cfg.escrow)} target="_blank" rel="noreferrer"><code>{ctx.cfg.escrow}</code></a>{" "}
            <a className="muted" href={`https://${d === 8453 ? "base" : "eth-sepolia"}.blockscout.com/address/${ctx.cfg.escrow}?tab=contract`} target="_blank" rel="noreferrer">source</a>
          </dd>
          <dt>Reactive contract ({ctx.rName})</dt>
          <dd>
            <a href={explorerAddr(ctx.rChainId, ctx.cfg.reactive)} target="_blank" rel="noreferrer"><code>{ctx.cfg.reactive}</code></a>
          </dd>
          <dt>Code and tests</dt>
          <dd>
            <a href={REPO} target="_blank" rel="noreferrer">GitHub</a> ·{" "}
            <a href={`${REPO}/actions`} target="_blank" rel="noreferrer">CI runs</a> ·{" "}
            <a href={`${REPO}/blob/main/TRANSACTIONS.md`} target="_blank" rel="noreferrer">TRANSACTIONS.md</a> ·{" "}
            <a href={VIDEO} target="_blank" rel="noreferrer">demo video</a>
          </dd>
        </dl>
      </section>

      <section className="panel">
        <h2>{NET === "mainnet" ? "Every branch, run on mainnet with real USDC" : "Every branch, run on testnet"}</h2>
        <p className="muted small">
          {NET === "mainnet" ? (
            <>v3, real money: escrow on Base, automation on Reactive mainnet, jobs paid in Circle USDC. The full v2 testnet record is on <a href={netHref("testnet", "#/judge")}>the testnet page</a>.</>
          ) : (
            hasMainnet && <>v2 on testnet. The v3 contracts (USDC jobs) also run on mainnet: <a href={netHref("mainnet", "#/judge")}>Base + Reactive mainnet runs</a>.</>
          )}
        </p>
        <p className="muted">
          Origin is the last human transaction. After it, nobody acts: the {ctx.rName} <code>react()</code> transaction requests the
          callback and the callback settles the job. The status column is read live from the escrow.
        </p>
        {!data && <p className="muted">Loading runs…</p>}
        {data && data.runs.length === 0 && <p className="muted">No runs recorded yet.</p>}
        {data && data.runs.length > 0 && (
          <div className="table-wrap">
            <table className="runs">
              <thead>
                <tr>
                  <th>Branch</th>
                  <th>Job</th>
                  <th>Origin</th>
                  <th>{ctx.rName} react()</th>
                  <th>Callback</th>
                  <th>Timing</th>
                  <th>Status now</th>
                </tr>
              </thead>
              <tbody>
                {data.runs.map((r, i) => {
                  const j = jobs[r.job];
                  return (
                    <tr key={i}>
                      <td>
                        <b>{r.branch}</b>
                        <small className="muted">{r.what}</small>
                      </td>
                      <td><a href={`#/job/${r.job}`}>#{r.job}</a></td>
                      <td>{tx(d, r.origin)}</td>
                      <td>{tx(ctx.rChainId, r.react)}</td>
                      <td>
                        {tx(d, r.callback)}
                        {r.extra?.map((x) => (
                          <small key={x.tx}>{x.label} {tx(x.r ? ctx.rChainId : d, x.tx)}</small>
                        ))}
                      </td>
                      <td>{r.latency ?? "–"}</td>
                      <td>{j ? `${j.status}, ${fmtMoney(j.amount, j.money)}` : "…"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data?.updated && NET === "testnet" && <p className="muted small">Recorded {data.updated}. Jobs #5 to #7 were created while the reactive contract was out of lREACT and settle through <code>fallbackSettle()</code>; jobs #9 and #10 ran during that outage and the pair was rerun cleanly as #11 and #12; the first deployment's runs and the full story are in <a href="https://github.com/nguyenkhangph/worklatch/blob/main/TRANSACTIONS.md" target="_blank" rel="noreferrer">TRANSACTIONS.md</a>.</p>}
      </section>

      <section className="panel">
        <h2>Where to look in the code</h2>
        <ul className="pointers">
          <li><code>WorkLatchReactive.react()</code>: mirrors escrow events into a watch list, subscribes Cron only while something is pending, at most 8 jobs per tick, retries up to 10 times.</li>
          <li><code>WorkLatchEscrow.release()</code> / <code>refund()</code>: only the callback proxy with our reactive contract as sender; anything not due is ignored, so early or duplicate callbacks are harmless.</li>
          <li><code>requestRevision()</code> and <code>proposeSplit()</code> / <code>acceptSplit()</code>: the client can ask for changes twice without disputing (Reactive re-arms the refund timer from the new deadline), and a dispute can end with a split both sides sign. Job #8 and job #4 above.</li>
          <li><code>fallbackSettle()</code>: if Reactive were down for a day past a deadline, anyone can apply the same rule. The job page shows the button when it becomes available.</li>
          <li><code>test/Invariant.t.sol</code>: random sequences of actions, callbacks and clock jumps; escrowed money stays fully backed and every job settles at most once.</li>
        </ul>
      </section>
    </main>
  );
}
