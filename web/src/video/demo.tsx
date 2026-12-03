import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import "@fontsource/bricolage-grotesque/500.css";
import "@fontsource/bricolage-grotesque/700.css";
import "@fontsource/bricolage-grotesque/800.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/jetbrains-mono/500.css";
import "../styles.css";
import "./video.css";
import "./demo.css";
import Latch3D, { type LatchPose } from "../Latch3D";
import { Fork } from "../Fork";
import { Backdrop } from "../App";
import type { StatusName } from "../chain";

/** Long demo (after the 21 s intro). Scene times come from timeline.json, written from the narration. */

type Scene = { id: string; from: number; to: number; voiceAt: number; voiceLen: number; text: string };
type Timeline = { total: number; scenes: Scene[] };

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x: number) => 1 - Math.pow(1 - clamp(x), 3);
const rise = (t: number, a: number, d = 0.45) => ease((t - a) / d);

function Up({ t, at, children, className, style }: { t: number; at: number; children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  const p = rise(t, at, 0.5);
  return (
    <div className={className} style={{ ...style, opacity: p, transform: `translateY(${(1 - p) * 26}px)` }}>
      {children}
    </div>
  );
}

/** Subtitles: the scene's narration split into sentences, timed by length. */
function Subs({ s, t }: { s: Scene; t: number }) {
  const parts = s.text.match(/[^.!?:]+[.!?:]?/g)?.map((x) => x.trim()).filter(Boolean) ?? [s.text];
  const total = parts.reduce((n, p) => n + p.length, 0);
  let acc = s.voiceAt;
  let cur = "";
  for (const p of parts) {
    const d = (p.length / total) * s.voiceLen;
    if (t >= acc - 0.05 && t < acc + d + 0.25) cur = p;
    acc += d;
  }
  if (!cur || t > s.voiceAt + s.voiceLen + 0.3) return null;
  return <div className="subs">{cur}</div>;
}

function Browser({ src, url, children, style }: { src: string; url: string; children?: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div className="browser" style={style}>
      <div className="browser-bar">
        <i /> <i /> <i />
        <span>{url}</span>
      </div>
      <div className="browser-view">
        <img src={src} alt="" />
        {children}
      </div>
    </div>
  );
}

/** Highlight box in screenshot pixel coordinates (screenshots are 1568x751). */
function Mark({ x, y, w, h, t, at, label }: { x: number; y: number; w: number; h: number; t: number; at: number; label?: string }) {
  const p = rise(t, at, 0.35);
  return (
    <div className="mark" style={{ left: `${(x / 1568) * 100}%`, top: `${(y / 751) * 100}%`, width: `${(w / 1568) * 100}%`, height: `${(h / 751) * 100}%`, opacity: p }}>
      {label && <span>{label}</span>}
    </div>
  );
}

type BranchSpec = {
  n: number;
  title: string;
  outcome: string;
  at: (lt: number) => { pose: LatchPose; ring: "deliver" | "review" | "none"; progress: number; status: StatusName; reason?: number };
};
const BRANCHES: Record<string, BranchSpec> = {
  approve: {
    n: 1, title: "The client approves", outcome: "Paid in seconds",
    at: (lt) => lt < 2.6 ? { pose: "locked", ring: "review", progress: 0.62, status: "Submitted" }
      : lt < 3.4 ? { pose: "approved", ring: "none", progress: 0, status: "Approved" }
      : { pose: "released", ring: "none", progress: 0, status: "Released", reason: 0 },
  },
  silent: {
    n: 2, title: "The client stays silent", outcome: "Paid when the review window ends",
    at: (lt) => lt < 5.2 ? { pose: "locked", ring: "review", progress: clamp(1 - lt / 5), status: "Submitted" }
      : { pose: "released", ring: "none", progress: 0, status: "Released", reason: 1 },
  },
  revision: {
    n: 3, title: "The client asks for changes", outcome: "Clock restarts, Reactive re-arms",
    at: (lt) => lt < 2.4 ? { pose: "locked", ring: "review", progress: 0.7 - lt * 0.05, status: "Submitted" }
      : lt < 7.8 ? { pose: "locked", ring: "deliver", progress: clamp(1 - (lt - 2.4) / 7), status: "Funded" }
      : lt < 9.2 ? { pose: "locked", ring: "review", progress: clamp(1 - (lt - 7.8) / 1.4), status: "Submitted" }
      : { pose: "released", ring: "none", progress: 0, status: "Released", reason: 1 },
  },
  dispute: {
    n: 4, title: "The client disputes", outcome: "No auto-pay. Settle with a split",
    at: (lt) => lt < 2.4 ? { pose: "locked", ring: "review", progress: 0.7 - lt * 0.05, status: "Submitted" }
      : lt < 7.6 ? { pose: "disputed", ring: "none", progress: 0, status: "Disputed" }
      : { pose: "released", ring: "none", progress: 0, status: "Released", reason: 4 },
  },
  refund: {
    n: 5, title: "The work never arrives", outcome: "The client is refunded",
    at: (lt) => lt < 4.4 ? { pose: "locked", ring: "deliver", progress: clamp(1 - lt / 4.2), status: "Funded" }
      : { pose: "refunded", ring: "none", progress: 0, status: "Refunded" },
  },
};

const CODE = [
  {
    file: "WorkLatchReactive.sol",
    lines: [
      "function react(LogRecord calldata log_) external onlySystem {",
      "    if (log_.topic0 == cronTopic) {",
      "        if (log_.chainId == block.chainid) _onTick(log_.txHash);",
      "        return;",
      "    }",
      "    ...",
      "}",
      "",
      "// Cron is on only while a job is pending",
      "if (_pending.length == 0 && cronActive) _cronOff();",
    ],
    hl: [1, 2, 9],
  },
  {
    file: "WorkLatchEscrow.sol",
    lines: [
      "modifier onlyReactiveCallback(address rvmSender) {",
      "    if (msg.sender != callbackProxy || rvmSender != reactive) revert NotAuthorized();",
      "    _;",
      "}",
      "function release(address rvmSender, uint256 jobId) external onlyReactiveCallback(rvmSender) {",
      "    if (j.status == Status.Approved) _release(jobId, j, ReleaseReason.Approved);",
      "    else if (j.status == Status.Submitted && block.timestamp >= j.reviewDeadline)",
      "        _release(jobId, j, ReleaseReason.ReviewExpired);",
      "    else emit CallbackIgnored(jobId, j.status, uint64(block.timestamp));",
      "}",
    ],
    hl: [1, 6, 8],
  },
  {
    file: "WorkLatchEscrow.sol",
    lines: [
      "/// Callback fees come only from the gas budget, never from escrow.",
      "function gasBudget() public view returns (uint256) {",
      "    uint256 reserved = totalLocked + totalOwed;",
      "    return address(this).balance > reserved ? address(this).balance - reserved : 0;",
      "}",
      "function pay(uint256 amount) external override {",
      "    if (msg.sender != callbackProxy) revert NotAuthorized();",
      "    if (amount > gasBudget()) revert InsufficientGasBudget(amount, gasBudget());",
      "    ...",
      "}",
    ],
    hl: [2, 7],
  },
];

const TESTS = [
  "test_silentClient_autoPaysAfterReviewWindow",
  "test_approve_paysImmediatelyWithoutCron",
  "test_dispute_blocksAutoPay",
  "test_dispute_evenAForgedCallbackCannotRelease",
  "test_missedDeadline_refundsClient",
  "test_earlyCallbackIsIgnored_thenRetried",
  "test_duplicateCallbackDoesNotDoublePay",
  "test_strangerCannotCallCallbacks",
  "test_proxyWithWrongReactiveSenderRejected",
  "test_proxyCannotSpendEscrowedFunds",
  "test_revertingRecipientDoesNotBlockCallback",
  "test_manyJobs_cronStaysOnUntilLastSettles",
  "test_givesUpAfterMaxAttempts",
  "test_releaseFailsWith57kLikeOnSepolia",
  "test_revision_resetsDeadlineAndReactiveRearmsRefund",
  "test_revision_ignoredThenClientRefunded",
  "test_split_settlesBothSidesWithFeeOnFreelancerPart",
  "test_split_counterOfferReplacesAndMustMatch",
  "testFuzz_settlementConservesValue",
  "invariant_solvent",
  "invariant_conservation",
  "invariant_terminalStatesStick",
];

function Demo({ tl }: { tl: Timeline }) {
  const [t, setT] = useState(0);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const t0 = (window as unknown as { __t0?: number }).__t0 ?? 0;
      setT(Math.max(0, performance.now() - t0) / 1000);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    (window as unknown as { __videoReady?: boolean }).__videoReady = true;
    return () => cancelAnimationFrame(raf);
  }, []);

  const cur = tl.scenes.find((s) => t >= s.from && t < s.to) ?? tl.scenes[tl.scenes.length - 1];
  const lt = t - cur.from;
  const alpha = Math.min(clamp(lt / 0.3), clamp((cur.to - t) / 0.3));
  const dark = ["approve", "silent", "revision", "dispute", "refund", "outro"].includes(cur.id);

  let body: React.ReactNode = null;
  switch (cur.id) {
    case "problem":
      body = (
        <div className="col pad">
          <Up t={lt} at={0.2} className="h1">Getting paid shouldn't need a reminder.</Up>
          <div className="pains">
            {["Chase the client", "Wait while a platform holds it", "Hope someone clicks release"].map((p, i) => (
              <Up key={p} t={lt} at={2.2 + i * 1.6} className="pain">{p}</Up>
            ))}
          </div>
        </div>
      );
      break;
    case "flow":
      body = (
        <div className="split pad">
          <div className="col">
            <Up t={lt} at={0.2} className="h2">One link. One payment.</Up>
            {[
              ["1", "Freelancer creates the job", "Scope, price, delivery time, review window. Share one link."],
              ["2", "Client funds it once", "The money sits in the escrow contract. The delivery clock starts."],
              ["3", "Freelancer submits the work", "Only a hash goes on-chain. The client can check the file matches."],
            ].map(([n, h, p], i) => (
              <Up key={n} t={lt} at={[0.9, 4.6, 7.0][i]} className="stepcard">
                <b>{n}</b>
                <div>
                  <h3>{h}</h3>
                  <p>{p}</p>
                </div>
              </Up>
            ))}
          </div>
          <Up t={lt} at={0.6} className="flow-shot">
            <Browser src="/vid/app-job8.jpg" url="worklatch.xyz/#/job/8" style={{ transform: `scale(${1 + lt * 0.004})` }} />
          </Up>
        </div>
      );
      break;
    case "approve":
    case "silent":
    case "revision":
    case "dispute":
    case "refund": {
      const b = BRANCHES[cur.id];
      const st = b.at(lt);
      body = (
        <div className="branch">
          <Latch3D key={cur.id} mode="live" pose={st.pose} ring={st.ring} progress={st.progress} className="branch-latch" label={b.outcome} />
          <div className="branch-head">
            <span className="chip">{b.n} of 5</span>
            <Up t={lt} at={0.2} className="branch-title">{b.title}</Up>
            <Up t={lt} at={0.6} className="branch-out">{b.outcome}</Up>
          </div>
          {cur.id === "dispute" && lt > 4.6 && (
            <div className="split-card" style={{ opacity: rise(lt, 4.6, 0.4) }}>
              <div><span>Freelancer offers</span><b>50 / 50</b></div>
              <div style={{ opacity: rise(lt, 6.4, 0.4) }}><span>Client</span><b>accepts</b></div>
              <div style={{ opacity: rise(lt, 7.6, 0.4) }}><span>One transaction</span><b>both sides paid</b></div>
            </div>
          )}
          {cur.id === "revision" && lt > 2.2 && (
            <div className="split-card" style={{ opacity: rise(lt, 2.2, 0.4) }}>
              <div><span>requestRevision</span><b>1 of 2</b></div>
              <div style={{ opacity: rise(lt, 3.6, 0.4) }}><span>Delivery clock</span><b>restarted</b></div>
              <div style={{ opacity: rise(lt, 7.8, 0.4) }}><span>Resubmitted, client silent</span><b>paid by Cron</b></div>
            </div>
          )}
          <div className="branch-fork">
            <Fork key={`${cur.id}-${st.status}`} status={st.status} releaseReason={st.reason} />
          </div>
        </div>
      );
      break;
    }
    case "arch": {
      const pulses = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => clamp(((lt - 2.5 - k * 1.5) % 4.5) / 1.2));
      const tick = (lt * 2) % 1; // Cron10 heartbeat, drawn twice a second for clarity
      const cb = clamp((lt - 9) / 1.4) * (lt < 11 ? 1 : 0) || clamp((lt - 12.5) / 1.4) * (lt < 14.5 ? 1 : 0);
      return (
        <Frame dark={false} alpha={alpha} s={cur} t={t}>
          <div className="col pad">
            <Up t={lt} at={0.2} className="h2">Two contracts. No server.</Up>
            <svg className="arch" viewBox="0 0 1580 640">
              <defs>
                <marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#12302b" /></marker>
                <marker id="ah2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#b8862b" /></marker>
              </defs>
              <g opacity={rise(lt, 0.8, 0.5)}>
                <rect x="20" y="120" width="520" height="380" rx="28" className="box" />
                <text x="60" y="180" className="bx-k">Ethereum Sepolia</text>
                <text x="60" y="235" className="bx-h">WorkLatchEscrow</text>
                <text x="60" y="285" className="bx-p">holds the money, checks every callback</text>
                <text x="60" y="455" className="bx-a">0xb9f8…5469</text>
              </g>
              <g opacity={rise(lt, 1.6, 0.5)}>
                <rect x="1040" y="120" width="520" height="380" rx="28" className="box dark" />
                <text x="1080" y="180" className="bx-k l">Reactive Lasna</text>
                <text x="1080" y="235" className="bx-h l">WorkLatchReactive</text>
                <text x="1080" y="285" className="bx-p l">mirrors funded jobs, decides when to pay</text>
                <text x="1080" y="455" className="bx-a l">0xB95f…9891</text>
                <circle cx="1470" cy="200" r={14 + tick * 26} fill="none" stroke="#58d6bd" strokeWidth="3" opacity={(1 - tick) * rise(lt, 5, 0.4)} />
                <circle cx="1470" cy="200" r="12" fill="#58d6bd" opacity={rise(lt, 5, 0.4)} />
                <text x="1440" y="160" className="bx-cron" opacity={rise(lt, 5, 0.4)}>Cron</text>
              </g>
              <g opacity={rise(lt, 2.4, 0.5)}>
                <line x1="560" y1="240" x2="1020" y2="240" stroke="#12302b" strokeWidth="3" markerEnd="url(#ah)" />
                <text x="790" y="215" textAnchor="middle" className="ar-t">events</text>
                {["JobFunded", "DeliverableSubmitted", "RevisionRequested", "JobApproved", "JobDisputed"].map((e, i) => (
                  <text key={e} x="790" y={278 + i * 30} textAnchor="middle" className="ar-e" opacity={0.35 + 0.65 * clamp(1 - Math.abs(((lt * 0.6) % 5) - i))}>{e}</text>
                ))}
                {pulses.map((p, i) => p > 0 && p < 1 && <circle key={i} cx={560 + p * 460} cy={240} r="9" fill="#e0b24a" />)}
              </g>
              <g opacity={rise(lt, 8.5, 0.5)}>
                <path d="M1040 420 C 900 560, 700 560, 560 420" fill="none" stroke="#b8862b" strokeWidth="4" strokeDasharray="10 9" markerEnd="url(#ah2)" />
                <text x="800" y="595" textAnchor="middle" className="ar-t">callback proxy: release() or refund()</text>
                {cb > 0 && cb < 1 && (() => {
                  const u = cb, x = (1 - u) ** 3 * 1040 + 3 * (1 - u) ** 2 * u * 900 + 3 * (1 - u) * u ** 2 * 700 + u ** 3 * 560;
                  const y = (1 - u) ** 3 * 420 + 3 * (1 - u) ** 2 * u * 560 + 3 * (1 - u) * u ** 2 * 560 + u ** 3 * 420;
                  return <circle cx={x} cy={y} r="12" fill="#58d6bd" />;
                })()}
              </g>
            </svg>
          </div>
        </Frame>
      );
    }
    case "code": {
      const d = (cur.to - cur.from) / 2;
      const i = Math.min(1, Math.floor(lt / d));
      const c = CODE[i];
      const llt = lt - i * d;
      body = (
        <div className="col pad">
          <Up t={lt} at={0.2} className="h2">Trust nothing, check everything.</Up>
          <div className="code" style={{ opacity: i < 1 ? Math.min(rise(llt, 0.05, 0.35), clamp((d - llt) / 0.3)) : rise(llt, 0.05, 0.35) }}>
            <div className="code-file">{c.file}</div>
            <pre>
              {c.lines.map((l, k) => (
                <div key={k} className={c.hl.includes(k) && llt > 0.8 ? "hl" : ""}>{l || " "}</div>
              ))}
            </pre>
          </div>
        </div>
      );
      break;
    }
    case "proof": {
      const shots = [
        { src: "/vid/app-judge.jpg", url: "worklatch.xyz/#/judge (live data from Sepolia + Lasna)", until: 8.0, cap: "The judge page: every branch, its transactions, status read live", marks: [{ x: 377, y: 330, w: 805, h: 62, at: 4.2, label: "revision" }, { x: 377, y: 400, w: 805, h: 98, at: 5.6, label: "dispute → split" }] },
        { src: "/vid/app-job8-proof.jpg", url: "worklatch.xyz/#/job/8", until: 15.5, cap: "Job #8: the client asked for changes, Reactive followed every step", marks: [{ x: 370, y: 298, w: 812, h: 66, at: 10.4, label: "timer re-armed on Lasna" }, { x: 370, y: 470, w: 812, h: 104, at: 12.6, label: "Cron tick, then paid" }] },
        { src: "/vid/rs-react8.jpg", url: "lasna.reactscan.net / tx 0x516b4fac…", until: 99, cap: "Reactscan: the react() from a Cron tick, one callback, confirmed on Sepolia", marks: [{ x: 586, y: 484, w: 650, h: 22, at: 16.6, label: "Cron LogRecord" }, { x: 178, y: 607, w: 1200, h: 90, at: 18.0, label: "callback confirmed" }] },
      ];
      const k = shots.findIndex((s) => lt < s.until);
      const sh = shots[k];
      const start = k === 0 ? 0 : shots[k - 1].until;
      const a = Math.min(rise(lt, start + 0.05, 0.35), clamp((sh.until - lt) / 0.3));
      body = (
        <div className="col pad proof">
          <Up t={lt} at={0.2} className="h2">Running live.</Up>
          <div style={{ opacity: a, display: "flex", flexDirection: "column", alignItems: "center", gap: 16 }}>
            <div className="shot-cap">{sh.cap}</div>
            <Browser src={sh.src} url={sh.url} style={{ transform: `scale(${1 + (lt - start) * 0.006})`, transformOrigin: "50% 60%" }}>
              {sh.marks.map((m, i) => <Mark key={i} {...m} t={lt} />)}
            </Browser>
          </div>
        </div>
      );
      break;
    }
    case "gas":
      body = (
        <div className="split pad gas">
          <div className="col">
            <Up t={lt} at={0.2} className="h2">What testnet taught us</Up>
            <Up t={lt} at={1.0}>
              <Browser src="/vid/bs-failed.jpg" url="first deployment / every release() call" style={{ width: 860 }}>
                <Mark x={210} y={444} w={1136} h={38} t={lt} at={2.6} label="Failed: out of gas, limit 57,542" />
              </Browser>
            </Up>
          </div>
          <div className="col gas-r">
            <Up t={lt} at={3.4} className="gas-n">
              <s>300,000</s> → 1,000,000
            </Up>
            <Up t={lt} at={4.2} className="gas-p">callback gas: the proxy keeps its share</Up>
            <Up t={lt} at={7.2} className="gas-test">Reactive ran out of lREACT twice: events missed while paused</Up>
            <Up t={lt} at={10.2} className="gas-test">Every late callback ignored by the escrow, nothing paid twice</Up>
            <Up t={lt} at={12.6} className="gas-ok"><code>fallbackSettle()</code> settles what it missed</Up>
          </div>
        </div>
      );
      break;
    case "tests":
      body = (
        <div className="split pad">
          <div className="col">
            <Up t={lt} at={0.1} className="big-n">52</Up>
            <Up t={lt} at={0.4} className="h2">tests + 4 invariants, CI on every push</Up>
          </div>
          <div className="tests" style={{ transform: `translateY(${-lt * 28}px)` }}>
            {TESTS.map((x, i) => (
              <Up key={x} t={lt} at={0.3 + i * 0.12}>
                <span className="ok">PASS</span> <code>{x}</code>
              </Up>
            ))}
          </div>
        </div>
      );
      break;
    case "outro":
      body = (
        <div className="outro-l">
          <Up t={lt} at={0.1} className="outro-mark"><img src="/latch.svg" alt="" /></Up>
          <Up t={lt} at={0.3} className="outro-name">WorkLatch</Up>
          <Up t={lt} at={0.7} className="outro-tag">Send one link. Get paid without asking.</Up>
          <Up t={lt} at={1.3} className="outro-addr">
            <span><b>worklatch.xyz</b> · github.com/nguyenkhangph/worklatch</span>
            <span>Escrow on Ethereum Sepolia <code>0xb9f83fa8E13414c8EfBDe5BBB37AD2012eC05469</code></span>
            <span>Reactive on Lasna <code>0xB95f830C465C3864b633Ab1fa65e91c899519891</code></span>
          </Up>
          <Up t={lt} at={1.8} className="outro-by">Built on Reactive Network</Up>
        </div>
      );
      break;
  }

  return (
    <Frame dark={dark} alpha={alpha} s={cur} t={t}>
      {body}
    </Frame>
  );
}

function Frame({ dark, alpha, s, t, children }: { dark: boolean; alpha: number; s: Scene; t: number; children: React.ReactNode }) {
  return (
    <div className={`stage demo ${dark ? "is-dark" : ""}`}>
      {!dark && (
        <div className="paper">
          <Backdrop />
        </div>
      )}
      <section className="scene" style={{ opacity: alpha, zIndex: 2 }}>
        {children}
      </section>
      <Subs s={s} t={t} />
    </div>
  );
}

fetch("/vid/timeline.json")
  .then((r) => r.json())
  .then((tl: Timeline) => createRoot(document.getElementById("root")!).render(<Demo tl={tl} />));
