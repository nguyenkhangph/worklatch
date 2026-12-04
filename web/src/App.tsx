import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatEther, keccak256, parseEther, parseUnits, toBytes, type Address, type Hash } from "viem";
import {
  connectWallet,
  ensureAllowance,
  escrowAbi,
  fmtMoney,
  mainnetReady,
  NET,
  netHref,
  explorerAddr,
  explorerTx,
  humanSeconds,
  isZero,
  loadCtx,
  PROXY,
  reactiveAbi,
  readJob,
  sendEscrow,
  short,
  SYSTEM,
  type Ctx,
  type Job,
} from "./chain";
import { Fork } from "./Fork";
import Judge from "./Judge";
import Receipt from "./Receipt";
import type { LatchPose } from "./Latch3D";

const Latch3D = lazy(() => import("./Latch3D"));
const LatchSlot = (p: React.ComponentProps<typeof Latch3D>) => (
  <Suspense fallback={<figure className={`latch3d ${p.className ?? ""}`}><div className="latch3d-stage" /></figure>}>
    <Latch3D {...p} />
  </Suspense>
);
import { buildLinks, Trail, type Ev, type Link } from "./trail";

// ------------------------------------------------------------------ hooks

function useHashRoute() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const f = () => setHash(location.hash);
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  const m = hash.match(/^#\/job\/(\d+)/);
  if (m) return { page: "job" as const, id: BigInt(m[1]) };
  if (/^#\/judge/.test(hash)) return { page: "judge" as const };
  const r = hash.match(/^#\/receipt\/(\d+)/);
  if (r) return { page: "receipt" as const, id: BigInt(r[1]) };
  return { page: "home" as const };
}

function useNow() {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

type Wallet = { account?: Address; connect: () => Promise<Address> };
function useWallet(): Wallet {
  const [account, setAccount] = useState<Address>();
  useEffect(() => {
    window.ethereum?.request({ method: "eth_accounts" }).then((a) => {
      const list = a as Address[];
      if (list?.length) setAccount(list[0]);
    });
    window.ethereum?.on?.("accountsChanged", (a) => setAccount((a as Address[])[0]));
  }, []);
  const connect = useCallback(async () => {
    const { account } = await connectWallet();
    setAccount(account);
    return account;
  }, []);
  return { account, connect };
}

// -------------------------------------------------------------------- app

export default function App() {
  const route = useHashRoute();
  const wallet = useWallet();
  const [ctx, setCtx] = useState<Ctx>();
  const [err, setErr] = useState<string>();
  const [hasMainnet, setHasMainnet] = useState(NET === "mainnet");
  useEffect(() => {
    loadCtx().then(setCtx).catch((e) => setErr(e.message));
    mainnetReady.then((ok) => ok && setHasMainnet(true));
  }, []);

  return (
    <div className="shell">
      <Backdrop />
      <header className="top">
        <a href="#/" className="brand" aria-label="WorkLatch home">
          <img src="./latch.svg" alt="" width={28} height={28} />
          WorkLatch
        </a>
        <nav className="topnav">
          {hasMainnet && <span className="netswitch" role="group" aria-label="Network">
            <a href={netHref("testnet")} className={NET === "testnet" ? "on" : undefined} title="v2 on Ethereum Sepolia + Reactive Lasna, paid in test ETH">Testnet</a>
            <a href={netHref("mainnet")} className={NET === "mainnet" ? "on" : undefined} title="v3 on Base + Reactive mainnet, paid in real USDC">Mainnet · USDC</a>
          </span>}
          <a href="#/judge" className={route.page === "judge" ? "on" : undefined}>For judges</a>
          <button className="ghost" onClick={() => wallet.connect().catch((e) => alert(e.message))}>
            {wallet.account ? short(wallet.account) : "Connect wallet"}
          </button>
        </nav>
      </header>
      {err && <p className="notice bad">{err}</p>}
      {ctx && isZero(ctx.cfg.escrow) && (
        <p className="notice">
          {NET === "mainnet" ? (
            <>The mainnet (Base + Reactive, USDC) contracts are not deployed yet. The live demo runs on <a href={netHref("testnet", "#/")}>testnet</a>.</>
          ) : (
            <>No contracts configured yet. Run <code>scripts/deploy.sh</code> to fill in <code>config.json</code>.</>
          )}
        </p>
      )}
      {ctx && route.page === "job" && <JobPage key={route.id.toString()} ctx={ctx} id={route.id} wallet={wallet} />}
      {ctx && route.page === "judge" && <Judge ctx={ctx} />}
      {ctx && route.page === "receipt" && <Receipt key={route.id.toString()} ctx={ctx} id={route.id} />}
      {ctx && route.page === "home" && <Home ctx={ctx} wallet={wallet} hasMainnet={hasMainnet} />}
      {ctx && !isZero(ctx.cfg.escrow) && <Health ctx={ctx} />}
    </div>
  );
}

// --------------------------------------------------------------- backdrop

/** Faint grid with a few cells that light up, and slow drifting colour blooms. */
const CELLS: [side: "l" | "r", x: number, y: number, delay: number][] = [
  ["l", 0, 2, 0], ["l", 1, 6, 2.4], ["l", 0, 11, 4.8], ["l", 1, 15, 1.2], ["l", 0, 19, 3.6],
  ["r", 0, 3, 1.6], ["r", 1, 8, 4.0], ["r", 0, 12, 0.6], ["r", 1, 17, 2.9], ["r", 0, 21, 5.4],
];
export function Backdrop() {
  return (
    <div className="bg" aria-hidden="true">
      <div className="bg-grid" />
      {CELLS.map(([side, x, y, d], i) => (
        <span key={i} className={`bg-cell ${side}`} style={{ ["--x" as string]: x, ["--y" as string]: y, animationDelay: `${d}s` }} />
      ))}
      <span className="blob blob-a" />
      <span className="blob blob-b" />
      <span className="blob blob-c" />
    </div>
  );
}

// ------------------------------------------------------------------- home

const MAX_DEMO_WINDOW = 300;

function Home({ ctx, wallet, hasMainnet }: { ctx: Ctx; wallet: Wallet; hasMainnet: boolean }) {
  const [busy, setBusy] = useState(false);
  const usdc = ctx.cfg.usdc;
  const [form, setForm] = useState({
    client: "",
    currency: usdc ? "usdc" : "native",
    amount: usdc ? "1" : "0.001",
    deliver: "2",
    deliverUnit: "min",
    review: "60",
    reviewUnit: "s",
    terms: "Logo for a coffee cart: SVG + PNG, two color variants, one revision round.",
  });
  const [msg, setMsg] = useState<string>();
  const unit = (u: string) => (u === "s" ? 1 : u === "min" ? 60 : u === "h" ? 3600 : 86400);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [k]: e.target.value });

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setMsg(undefined);
    const dSec = Number(form.deliver) * unit(form.deliverUnit), rSec = Number(form.review) * unit(form.reviewUnit);
    if (dSec > MAX_DEMO_WINDOW || rSec > MAX_DEMO_WINDOW) {
      setMsg(`On this testnet demo, keep both windows at ${MAX_DEMO_WINDOW / 60} minutes or less (see the note below the form).`);
      return;
    }
    setBusy(true);
    try {
      const account = wallet.account ?? (await wallet.connect());
      const client = form.client.trim() ? (form.client.trim() as Address) : ("0x0000000000000000000000000000000000000000" as Address);
      const d = BigInt(Math.round(Number(form.deliver) * unit(form.deliverUnit)));
      const r = BigInt(Math.round(Number(form.review) * unit(form.reviewUnit)));
      const hash =
        usdc && form.currency === "usdc"
          ? await sendEscrow(ctx, account, "createJobWithToken", [client, usdc, parseUnits(form.amount, 6), d, r, form.terms])
          : await sendEscrow(ctx, account, "createJob", [client, parseEther(form.amount), d, r, form.terms]);
      const rc = await ctx.dest.getTransactionReceipt({ hash });
      const created = rc.logs.filter((l) => l.address.toLowerCase() === ctx.cfg.escrow.toLowerCase());
      const id = BigInt(created[created.length - 1].topics[1]!);
      location.hash = `#/job/${id}`;
    } catch (e) {
      setMsg((e as Error).message.split("\n")[0]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <section className="hero">
        <div className="hero-copy">
          <h1>
            Send one link.
            <br />
            Get paid without asking.
          </h1>
          <p className="lede">
            Your client funds the job once. You deliver. If nobody objects before the review window closes, Reactive Network pays
            you from escrow at that moment. Miss your deadline and the client gets the money back. No bot, no platform, no claim button.
          </p>
          <a className="cta" href="#create">Create a job</a>
        </div>
        <LatchSlot mode="demo" className="hero-latch" />
      </section>

      <section className="paths" aria-label="The four ways a job ends">
        <h2>Four ways out, none of them need a button</h2>
        <Fork status="Submitted" />
      </section>

      <section className="panel" id="create">
        <h2>Create a job</h2>
        <form onSubmit={create} className="grid">
          <label className="wide">
            Scope and acceptance criteria
            <textarea rows={3} value={form.terms} onChange={set("terms")} required />
            <small>Your client sees this text and its hash before paying.</small>
          </label>
          <label>
            Price
            <span className="pair">
              <input inputMode="decimal" value={form.amount} onChange={set("amount")} required />
              {usdc ? (
                <select value={form.currency} onChange={set("currency")} aria-label="Currency">
                  <option value="usdc">USDC</option>
                  <option value="native">{ctx.destChain.nativeCurrency.symbol}</option>
                </select>
              ) : (
                <span className="unit">{ctx.destChain.nativeCurrency.symbol}</span>
              )}
            </span>
          </label>
          <label>
            Client wallet
            <input placeholder="Leave empty: whoever opens the link" value={form.client} onChange={set("client")} />
          </label>
          <label>
            Time to deliver after funding
            <span className="pair">
              <input inputMode="numeric" value={form.deliver} onChange={set("deliver")} required />
              <select value={form.deliverUnit} onChange={set("deliverUnit")}>
                <option value="s">seconds</option><option value="min">minutes</option><option value="h">hours</option><option value="d">days</option>
              </select>
            </span>
          </label>
          <label>
            Review window after you submit
            <span className="pair">
              <input inputMode="numeric" value={form.review} onChange={set("review")} required />
              <select value={form.reviewUnit} onChange={set("reviewUnit")}>
                <option value="s">seconds</option><option value="min">minutes</option><option value="h">hours</option><option value="d">days</option>
              </select>
            </span>
            <small>60–120 seconds is enough to watch Reactive settle it live.</small>
          </label>
          <div className="wide actions">
            <button disabled={busy}>{busy ? "Creating job…" : "Create job and get link"}</button>
            {msg && <span className="bad">{msg}</span>}
          </div>
          {NET === "mainnet" ? (
            <p className="wide muted small">
              Mainnet, real money: escrow on Base, automation on Reactive mainnet, paid in USDC (Circle) or ETH. Unaudited demo contracts, so keep
              amounts small. Windows are capped at {MAX_DEMO_WINDOW / 60} minutes because every Cron10 tick while a job is pending is billed in REACT.
            </p>
          ) : (
            <p className="wide muted small">
              Testnet demo: windows are capped at {MAX_DEMO_WINDOW / 60} minutes. While a job is pending, the reactive contract listens to the Cron10 heartbeat, and
              every tick is billed in lREACT, so a job left open for days would drain this demo's testnet budget. A production deployment would use Cron100 or slower.
              {hasMainnet && <>Real USDC on Base: switch to <a href={netHref("mainnet", "#/")}>Mainnet · USDC</a>.</>}
            </p>
          )}
        </form>
      </section>
    </main>
  );
}

// -------------------------------------------------------------------- job

function JobPage({ ctx, id, wallet }: { ctx: Ctx; id: bigint; wallet: Wallet }) {
  const [job, setJob] = useState<Job>();
  const [terms, setTerms] = useState<string>();
  const [links, setLinks] = useState<Link[]>([]);
  const [events, setEvents] = useState<Ev[]>([]);
  const [watch, setWatch] = useState<{ action: number; dueAt: bigint; attempts: number }>();
  const [err, setErr] = useState<string>();
  const [trailErr, setTrailErr] = useState<string>();
  const trail = useMemo(() => new Trail(ctx, id), [ctx, id]);
  const now = useNow();
  const polling = useRef(false);

  const refresh = useCallback(async () => {
    if (polling.current) return;
    polling.current = true;
    try {
      const j = await readJob(ctx, id);
      setJob(j);
      if (j.status === "None") return;
      const w = (await ctx.rnk.readContract({ address: ctx.cfg.reactive, abi: reactiveAbi, functionName: "watches", args: [id] }).catch(() => undefined)) as
        | readonly [number, number, bigint, bigint, bigint]
        | undefined;
      if (w) setWatch({ action: w[0], attempts: w[1], dueAt: w[2] });
      const publish = () => {
        setLinks(buildLinks(trail));
        setEvents([...trail.events]);
        const created = trail.events.find((e) => e.name === "JobCreated");
        if (created) setTerms(created.args.terms as string);
      };
      try {
        await trail.refreshDest();
        publish();
        await trail.refreshRnk();
        publish();
        setTrailErr(undefined);
      } catch (e) {
        setTrailErr((e as Error).message.split("\n")[0]);
      }
    } catch (e) {
      setErr((e as Error).message.split("\n")[0]);
    } finally {
      polling.current = false;
    }
  }, [ctx, id, trail]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 4000);
    return () => clearInterval(t);
  }, [refresh]);

  if (err) return <p className="notice bad">{err}</p>;
  if (!job) return <p className="muted">Loading job #{id.toString()}…</p>;
  if (job.status === "None") return <p className="notice">Job #{id.toString()} does not exist on this escrow.</p>;

  const me = wallet.account?.toLowerCase();
  const isFreelancer = me === job.freelancer.toLowerCase();
  const isClient = !!me && (isZero(job.client) ? job.status === "Open" && !isFreelancer : me === job.client.toLowerCase());
  const released = events.find((e) => e.name === "JobReleased");
  const disputedThenRefunded = job.status === "Refunded" && events.some((e) => e.name === "JobDisputed");
  const reason = released ? Number(released.args.reason) : disputedThenRefunded ? 9 : undefined;
  const sym = job.money.symbol;
  const shareUrl = `${location.origin}${location.pathname}${location.search}#/job/${id}`;

  return (
    <main>
      <section className="jobhead">
        <div className="jobhead-copy">
          <p className="muted">Job #{id.toString()}</p>
          <span className={`pill ${pillTone(job.status)}`}>{statusLine({ ...job, releaseReason: released ? Number(released.args.reason) : undefined })}</span>
          <h1 className="price">
            {fmtMoney(job.amount, job.money).replace(` ${sym}`, "")} <span>{sym}</span>
          </h1>
          <ShareLink url={shareUrl} />
        </div>
        <LatchSlot mode="live" className="job-latch" {...latchProps(job, now)} />
      </section>

      <section className="panel">
        <Fork status={job.status} releaseReason={reason} />
        <Clock job={job} now={now} watch={watch} />
      </section>

      <section className="two">
        <div className="panel">
          <h2>Terms</h2>
          <p className="terms">{terms ?? "Loading terms…"}</p>
          <dl className="facts">
            <dt>Terms hash</dt><dd><code title={job.termsHash}>{short(job.termsHash, 10)}</code>{terms && keccak256(toBytes(terms)) === job.termsHash && <span className="ok"> matches</span>}</dd>
            <dt>Freelancer</dt><dd><Addr ctx={ctx} a={job.freelancer} /></dd>
            <dt>Client</dt><dd>{isZero(job.client) ? "Whoever funds the link" : <Addr ctx={ctx} a={job.client} />}</dd>
            <dt>Delivery</dt><dd>{humanSeconds(Number(job.deliverWindow))} after funding</dd>
            <dt>Review</dt><dd>{humanSeconds(Number(job.reviewWindow))} after submission</dd>
          </dl>
        </div>
        <Actions ctx={ctx} job={job} wallet={wallet} isClient={isClient} isFreelancer={isFreelancer} onDone={refresh} sym={sym} revisionNote={[...events].reverse().find((e) => e.name === "RevisionRequested")?.args.note as string | undefined} />
      </section>

      <Proof ctx={ctx} links={links} error={trailErr} />
    </main>
  );
}

function latchProps(j: Job, now: number): { pose: LatchPose; ring: "deliver" | "review" | "none"; progress: number; label: string } {
  const frac = (deadline: bigint, win: bigint) => Math.max(0, Math.min(1, (Number(deadline) - now) / Math.max(1, Number(win))));
  switch (j.status) {
    case "Funded":
      return { pose: "locked", ring: "deliver", progress: frac(j.deliverDeadline, j.deliverWindow), label: "Locked, waiting for delivery" };
    case "Submitted":
      return { pose: "locked", ring: "review", progress: frac(j.reviewDeadline, j.reviewWindow), label: "Locked, review window running" };
    case "Approved":
      return { pose: "approved", ring: "none", progress: 0, label: "Approved, payment on its way" };
    case "Disputed":
      return { pose: "disputed", ring: "none", progress: 0, label: "Disputed, funds stay locked" };
    case "Released":
      return { pose: "released", ring: "none", progress: 0, label: "Paid to the freelancer" };
    case "Refunded":
      return { pose: "refunded", ring: "none", progress: 0, label: "Refunded to the client" };
    default:
      return { pose: "open", ring: "none", progress: 0, label: j.status === "Cancelled" ? "Cancelled" : "Waiting for the client to fund" };
  }
}

function pillTone(s: Job["status"]) {
  if (s === "Released" || s === "Approved") return "paid";
  if (s === "Disputed") return "locked";
  if (s === "Refunded" || s === "Cancelled") return "done";
  return "live";
}

function statusLine(j: Job & { releaseReason?: number }) {
  switch (j.status) {
    case "Open": return "Waiting for the client to fund";
    case "Funded": return "Funded, waiting for delivery";
    case "Submitted": return "Delivered, client reviewing";
    case "Approved": return "Approved, payment on its way";
    case "Disputed": return "Disputed, funds locked";
    case "Released": return j.releaseReason === 4 ? "Settled by agreed split" : "Freelancer paid";
    case "Refunded": return "Client refunded";
    case "Cancelled": return "Cancelled by freelancer";
    default: return j.status;
  }
}

function Clock({ job, now, watch }: { job: Job; now: number; watch?: { action: number; dueAt: bigint; attempts: number } }) {
  let text: string;
  if (job.status === "Funded") {
    const left = Number(job.deliverDeadline) - now;
    text = left > 0
      ? `Delivery due in ${humanSeconds(left)}. If nothing is submitted by then, Reactive refunds the client.`
      : "Delivery deadline passed. Reactive is refunding the client on its next Cron tick.";
  } else if (job.status === "Submitted") {
    const left = Number(job.reviewDeadline) - now;
    text = left > 0
      ? `Review window closes in ${humanSeconds(left)}. If the client does nothing, Reactive pays the freelancer then.`
      : "Review window closed. Reactive is paying the freelancer on its next Cron tick.";
  } else if (job.status === "Approved") text = "Approved. Reactive picked up the approval and is sending the payment callback.";
  else if (job.status === "Disputed") text = "Disputed. Automatic payment is blocked. There is no arbiter: the funds stay locked until both sides agree on a split, or one side gives in.";
  else if (job.status === "Open") text = "Nothing is locked yet. The clock starts when the client funds the job.";
  else text = "Settled. Nothing left to watch.";
  const watching = watch && watch.action !== 0;
  return (
    <p className="clock">
      {text}
      {watching && <span className="muted"> Reactive is watching this job{watch.attempts ? `, ${watch.attempts} callback request${watch.attempts > 1 ? "s" : ""} so far` : ""}.</span>}
    </p>
  );
}

function ShareLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="share">
      <input readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Job link" />
      <button className="ghost" onClick={() => navigator.clipboard.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}

function Addr({ ctx, a, chain }: { ctx: Ctx; a: string; chain?: number }) {
  return (
    <a href={explorerAddr(chain ?? ctx.cfg.destChainId, a)} target="_blank" rel="noreferrer">
      <code>{short(a)}</code>
    </a>
  );
}

// ---------------------------------------------------------------- actions

function Actions(p: { ctx: Ctx; job: Job; wallet: Wallet; isClient: boolean; isFreelancer: boolean; onDone: () => void; sym: string; revisionNote?: string }) {
  const { ctx, job, wallet, isClient, isFreelancer, onDone, sym, revisionNote } = p;
  const [busy, setBusy] = useState<string>();
  const [msg, setMsg] = useState<string>();
  const [link, setLink] = useState("");
  const [fileHash, setFileHash] = useState<Hash>();
  const [fileName, setFileName] = useState<string>();
  const [reason, setReason] = useState("");
  const [check, setCheck] = useState<{ name: string; ok: boolean }>();
  const [note, setNote] = useState("");
  const [pct, setPct] = useState(50);
  const [extra, setExtra] = useState<{ revLeft: number; splitBy?: string; splitBps: number }>();
  useEffect(() => {
    const read = (fn: string) => ctx.dest.readContract({ address: ctx.cfg.escrow, abi: escrowAbi, functionName: fn as never, args: [job.id] as never }).catch(() => undefined);
    Promise.all([read("revisionsUsed"), read("splitProposer"), read("splitBps")]).then(([used, by, bps]) => {
      if (used === undefined) return setExtra(undefined); // older escrow without v2 features
      setExtra({ revLeft: 2 - Number(used), splitBy: by && !isZero(by as string) ? (by as string) : undefined, splitBps: Number(bps ?? 0) });
    });
  }, [ctx, job.id, job.status, busy]);

  async function run(label: string, fn: string, args: readonly unknown[], value?: bigint, token?: Address) {
    setBusy(label);
    setMsg(undefined);
    try {
      const account = wallet.account ?? (await wallet.connect());
      if (token) {
        setBusy(`Approving ${job.money.symbol}…`);
        await ensureAllowance(ctx, account, token, job.amount);
        setBusy(label);
      }
      const tx = await sendEscrow(ctx, account, fn, args, value);
      setMsg(`${label} done. Tx ${short(tx, 10)}`);
      onDone();
    } catch (e) {
      setMsg((e as Error).message.split("\n")[0]);
    } finally {
      setBusy(undefined);
    }
  }

  const hashFile = async (f: File) => keccak256(new Uint8Array(await f.arrayBuffer()));
  const workHash = fileHash ?? (link.trim() ? keccak256(toBytes(link.trim())) : undefined);

  return (
    <div className="panel">
      <h2>{isFreelancer ? "You are the freelancer" : isClient ? "You are the client" : "Actions"}</h2>
      {!wallet.account && <p className="muted">Connect a wallet to act on this job.</p>}

      {job.status === "Open" && isClient && (
        <>
          <p>
            Paying locks {fmtMoney(job.amount, job.money)} in the escrow contract, not with the freelancer. You only need to do this once.
            {!isZero(job.token) && <> Your wallet asks twice: first to let the escrow take exactly this amount of {sym}, then to fund.</>}
          </p>
          <button disabled={!!busy} onClick={() => (isZero(job.token) ? run("Fund", "fund", [job.id], job.amount) : run("Fund", "fund", [job.id], undefined, job.token))}>
            {busy ?? `Fund ${fmtMoney(job.amount, job.money)}`}
          </button>
        </>
      )}
      {job.status === "Open" && isFreelancer && (
        <>
          <p>Send the link above to your client. Nothing happens until they fund it.</p>
          <button className="ghost" disabled={!!busy} onClick={() => run("Cancel", "cancel", [job.id])}>Cancel job</button>
        </>
      )}

      {job.status === "Funded" && extra && extra.revLeft < 2 && (isClient || isFreelancer) && (
        <p className="revnote">
          {isClient ? "You asked for changes" : "The client asked for changes"} ({2 - extra.revLeft} of 2){revisionNote ? <>: <q>{revisionNote}</q>.</> : "."}{" "}
          {isClient ? "Waiting for the freelancer to resubmit. If they miss the new deadline, you are refunded automatically." : "Resubmit before the new deadline."}
        </p>
      )}
      {job.status === "Funded" && isFreelancer && (
        <>
          <p>Submit a file or a link. Only its hash goes on-chain; send the file itself to your client as usual.</p>
          <label className="drop">
            <input type="file" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setFileName(f.name); setFileHash(await hashFile(f)); } }} />
            {fileName ? `${fileName}` : "Choose the delivered file"}
          </label>
          <input placeholder="…or paste a link (Figma, Drive, IPFS)" value={link} onChange={(e) => { setLink(e.target.value); setFileHash(undefined); setFileName(undefined); }} />
          {workHash && <p className="muted">Hash <code>{short(workHash, 12)}</code></p>}
          <button disabled={!!busy || !workHash} onClick={() => run("Submit", "submit", [job.id, workHash, fileName ?? link.trim()])}>{busy ?? "Submit work"}</button>
        </>
      )}

      {(job.status === "Submitted" || job.status === "Approved" || job.status === "Disputed" || job.status === "Released") && !isZero(job.workHash) && (
        <div className="verify">
          <p>Delivered hash <code title={job.workHash}>{short(job.workHash, 12)}</code></p>
          <label className="drop small">
            <input type="file" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCheck({ name: f.name, ok: (await hashFile(f)) === job.workHash }); }} />
            Check a file you received
          </label>
          {check && <p className={check.ok ? "ok" : "bad"}>{check.name} {check.ok ? "matches what was submitted" : "does not match the submitted hash"}</p>}
        </div>
      )}

      {job.status === "Submitted" && isClient && (
        <>
          <p>Do nothing and the freelancer is paid when the window closes. Approve to pay now, ask for changes, or dispute to stop the automatic payment.</p>
          <div className="row">
            <button disabled={!!busy} onClick={() => run("Approve", "approve", [job.id])}>{busy === "Approve" ? "Approving…" : "Approve and pay now"}</button>
          </div>
          {extra && extra.revLeft > 0 && (
            <div className="revise">
              <input placeholder="What should change? (sent with the request)" value={note} onChange={(e) => setNote(e.target.value)} />
              <button className="ghost" disabled={!!busy || !note.trim()} onClick={() => run("Request changes", "requestRevision", [job.id, note.trim()])}>
                {busy === "Request changes" ? "Requesting…" : `Request changes (${extra.revLeft} left)`}
              </button>
              <small className="muted">The money stays in escrow. The freelancer gets a fresh {humanSeconds(Number(job.deliverWindow))} to resubmit; if they don't, you are refunded automatically.</small>
            </div>
          )}
          <input placeholder="What is missing? (required to dispute)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className="danger" disabled={!!busy || !reason.trim()} onClick={() => run("Dispute", "dispute", [job.id, reason.trim()])}>{busy === "Dispute" ? "Disputing…" : "Dispute and lock funds"}</button>
          <small className="muted">There is no arbiter. Disputed funds stay locked until you and the freelancer agree on a split, or one of you gives in.</small>
        </>
      )}

      {job.status === "Disputed" && (isClient || isFreelancer) && extra && (
        <div className="split">
          <h3>Settle without an arbiter</h3>
          {extra.splitBy && extra.splitBy.toLowerCase() !== wallet.account?.toLowerCase() ? (
            <>
              <p>
                {extra.splitBy.toLowerCase() === job.client.toLowerCase() ? "The client" : "The freelancer"} offers{" "}
                <b>{extra.splitBps / 100}%</b> to the freelancer and <b>{100 - extra.splitBps / 100}%</b> back to the client.
              </p>
              <button disabled={!!busy} onClick={() => run("Accept split", "acceptSplit", [job.id, extra.splitBps])}>{busy === "Accept split" ? "Settling…" : "Accept and settle now"}</button>
            </>
          ) : extra.splitBy ? (
            <p className="muted">Your offer of {extra.splitBps / 100}% to the freelancer is waiting for the other side.</p>
          ) : null}
          <div className="row">
            <input type="number" min={0} max={100} step={5} value={pct} onChange={(e) => setPct(Math.max(0, Math.min(100, Number(e.target.value))))} aria-label="Freelancer share in percent" />
            <button className="ghost" disabled={!!busy} onClick={() => run("Offer split", "proposeSplit", [job.id, Math.round(pct * 100)])}>
              {extra.splitBy ? "Make a new offer" : "Offer"}: {pct}% to freelancer
            </button>
          </div>
          {isClient && <button className="ghost" disabled={!!busy} onClick={() => run("Release", "releaseDisputed", [job.id])}>Withdraw dispute and pay freelancer in full</button>}
          {isFreelancer && <button className="ghost" disabled={!!busy} onClick={() => run("Refund", "refundDisputed", [job.id])}>Give up and refund client in full</button>}
        </div>
      )}

      {(job.status === "Funded" || job.status === "Submitted" || job.status === "Approved") && (
        <Fallback ctx={ctx} job={job} busy={!!busy} onRun={() => run("Fallback", "fallbackSettle", [job.id])} />
      )}

      {(job.status === "Released" || job.status === "Refunded" || job.status === "Cancelled") && (
        <p>This job is settled. Nothing else to do. {job.status !== "Cancelled" && <a href={`#/receipt/${job.id}`}>View the receipt</a>}</p>
      )}
      {!isClient && !isFreelancer && wallet.account && job.status !== "Released" && job.status !== "Refunded" && (
        <p className="muted">This wallet is not a party to the job.</p>
      )}
      {msg && <p className="msg">{msg}</p>}
    </div>
  );
}

/** Safety net: if Reactive were down for `fallbackDelay` past the deadline, anyone may settle by hand. */
function Fallback({ ctx, job, busy, onRun }: { ctx: Ctx; job: Job; busy: boolean; onRun: () => void }) {
  const [delay, setDelay] = useState<bigint>();
  const now = useNow();
  useEffect(() => {
    ctx.dest.readContract({ address: ctx.cfg.escrow, abi: escrowAbi, functionName: "fallbackDelay" }).then((v) => setDelay(v as bigint)).catch(() => undefined);
  }, [ctx]);
  if (delay === undefined) return null;
  const base = job.status === "Funded" ? job.deliverDeadline : job.reviewDeadline;
  const at = Number(base + delay);
  const open = now >= at;
  const outcome = job.status === "Funded" ? "refund the client" : "pay the freelancer";
  return (
    <details className="fallback" open={open}>
      <summary>If Reactive is down</summary>
      <p className="muted">
        Reactive settles this job on its own. Only if no callback arrives {humanSeconds(Number(delay))} after the deadline can anyone
        apply the same rule by hand, which would {outcome}.
      </p>
      <button className="ghost" disabled={busy || !open} onClick={onRun}>
        {open ? `Settle by hand: ${outcome}` : `Available ${new Date(at * 1000).toLocaleString()}`}
      </button>
    </details>
  );
}

// ------------------------------------------------------------------ proof

function Proof({ ctx, links, error }: { ctx: Ctx; links: Link[]; error?: string }) {
  const d = ctx.cfg.destChainId;
  const tx = (chain: number, e?: Ev) =>
    e ? (
      <a href={explorerTx(chain, e.tx)} target="_blank" rel="noreferrer"><code>{short(e.tx, 10)}</code></a>
    ) : (
      <span className="muted">waiting</span>
    );
  return (
    <section className="panel proof">
      <h2>On-chain proof</h2>
      <p className="muted">
        Every step, with the transaction on {ctx.destChain.name} and the {ctx.rChainId === 5318007 ? "Reactive Lasna" : "Reactive mainnet"} <code>react()</code> transaction that
        handled it. Callbacks are cross-checked with <code>rnk_getCallBackLogs</code>.
      </p>
      {error && <p className="bad">Could not read logs: {error}</p>}
      {links.length === 0 && !error && <p className="muted">No events yet. They appear here a few seconds after each transaction.</p>}
      <ol className="chain">
        {links.map((l, i) => (
          <li key={i}>
            <span className="step">{l.label}</span>
            {l.cron ? (
              <span className="lane"><em>Trigger</em><span>Cron heartbeat on {ctx.rName}, no transaction from anyone</span></span>
            ) : (
              <span className="lane"><em>{ctx.destChain.name}</em>{tx(d, l.origin)}</span>
            )}
            {!l.noReact && <span className="lane"><em>{ctx.rName} react()</em>{tx(ctx.rChainId, l.react)}</span>}
            {l.react?.name === "CallbackRequested" && (
              <span className="lane"><em>Callback</em>{tx(d, l.callback)}{l.callback && <b className={l.callback.name === "CallbackIgnored" ? "muted" : "ok"}> {l.callback.name === "CallbackIgnored" ? "ignored, too early" : l.callback.name === "JobRefunded" ? "refunded" : "paid"}</b>}</span>
            )}
            {l.proof && (
              <span className={`lane small ${l.proof.ok ? "ok" : "muted"}`}><em>getCallBackLogs</em>{l.proof.ok ? "verified" : l.proof.ok === null ? "unavailable" : "pending"}: {l.proof.detail}</span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

// ----------------------------------------------------------------- health

const reservesAbi = [{ type: "function", name: "reserves", stateMutability: "view", inputs: [{ name: "", type: "address" }], outputs: [{ name: "", type: "uint256" }] }] as const;

function Health({ ctx }: { ctx: Ctx }) {
  const [h, setH] = useState<{ rDebt?: bigint; eDebt?: bigint; budget?: bigint; cron?: boolean; pending?: bigint; rBal?: bigint; rRes?: bigint }>({});
  useEffect(() => {
    if (isZero(ctx.cfg.escrow)) return;
    const load = async () => {
      const [rDebt, cron, pending, rBal, eDebt, budget, rRes] = await Promise.all([
        ctx.rnk.readContract({ address: SYSTEM, abi: debtAbi, functionName: "debt", args: [ctx.cfg.reactive] }).catch(() => undefined),
        ctx.rnk.readContract({ address: ctx.cfg.reactive, abi: reactiveAbi, functionName: "cronActive" }).catch(() => undefined),
        ctx.rnk.readContract({ address: ctx.cfg.reactive, abi: reactiveAbi, functionName: "pendingCount" }).catch(() => undefined),
        ctx.rnk.getBalance({ address: ctx.cfg.reactive }).catch(() => undefined),
        ctx.dest.readContract({ address: PROXY[ctx.cfg.destChainId], abi: debtAbi, functionName: "debt", args: [ctx.cfg.escrow] }).catch(() => undefined),
        ctx.dest.readContract({ address: ctx.cfg.escrow, abi: escrowAbi, functionName: "gasBudget" }).catch(() => undefined),
        // lREACT deposited for this contract on the Lasna system contract (what pays for react() and callbacks)
        ctx.rnk.readContract({ address: SYSTEM, abi: reservesAbi, functionName: "reserves", args: [ctx.cfg.reactive] }).catch(() => undefined),
      ]);
      setH({ rDebt, cron: cron as boolean, pending: pending as bigint, rBal, eDebt, budget: budget as bigint, rRes: rRes as bigint | undefined });
    };
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [ctx]);
  const fmt = (v?: bigint) => (v === undefined ? "–" : Number(formatEther(v)).toFixed(4));
  const bad = (h.rDebt ?? 0n) > 0n || (h.eDebt ?? 0n) > 0n;
  return (
    <footer className="health">
      <span className={bad ? "bad" : "ok"}>{bad ? "Debt above zero: callbacks paused until it is paid" : "No debt on either side"}</span>
      <span>
        Reactive <Addr ctx={ctx} a={ctx.cfg.reactive} chain={ctx.rChainId} />: {h.cron ? `Cron on, ${h.pending ?? 0} job(s) pending` : "Cron off, nothing pending"}, {h.rRes !== undefined && <>reserve {fmt(h.rRes)} {ctx.rSym}, </>}balance {fmt(h.rBal)} {ctx.rSym}, debt {fmt(h.rDebt)}
      </span>
      <span>
        Escrow <Addr ctx={ctx} a={ctx.cfg.escrow} />: gas budget {fmt(h.budget)}, debt {fmt(h.eDebt)}
      </span>
    </footer>
  );
}

const debtAbi = [
  { type: "function", name: "debt", stateMutability: "view", inputs: [{ name: "c", type: "address" }], outputs: [{ type: "uint256" }] },
] as const;
