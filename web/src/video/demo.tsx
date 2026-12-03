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
  dispute: {
    n: 3, title: "The client disputes", outcome: "Auto-pay blocked, funds stay locked",
    at: (lt) => lt < 3 ? { pose: "locked", ring: "review", progress: 0.7 - lt * 0.05, status: "Submitted" }
      : { pose: "disputed", ring: "none", progress: 0, status: "Disputed" },
  },
  refund: {
    n: 4, title: "The work never arrives", outcome: "The client is refunded",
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
  "testFuzz_settlementConservesValue",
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
  const dark = ["approve", "silent", "dispute", "refund", "outro"].includes(cur.id);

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
            <Browser src="/vid/app-job1.jpg" url="worklatch / job #1" style={{ transform: `scale(${1 + lt * 0.004})` }} />
          </Up>
        </div>
      );
      break;
    case "approve":
    case "silent":
    case "dispute":
    case "refund": {
      const b = BRANCHES[cur.id];
      const st = b.at(lt);
      body = (
        <div className="branch">
          <Latch3D key={cur.id} mode="live" pose={st.pose} ring={st.ring} progress={st.progress} className="branch-latch" label={b.outcome} />
          <div className="branch-head">
            <span className="chip">{b.n} of 4</span>
            <Up t={lt} at={0.2} className="branch-title">{b.title}</Up>
            <Up t={lt} at={0.6} className="branch-out">{b.outcome}</Up>
          </div>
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
                <text x="60" y="455" className="bx-a">0xff94…e667</text>
              </g>
              <g opacity={rise(lt, 1.6, 0.5)}>
                <rect x="1040" y="120" width="520" height="380" rx="28" className="box dark" />
                <text x="1080" y="180" className="bx-k l">Reactive Lasna</text>
                <text x="1080" y="235" className="bx-h l">WorkLatchReactive</text>
                <text x="1080" y="285" className="bx-p l">mirrors funded jobs, decides when to pay</text>
                <text x="1080" y="455" className="bx-a l">0x1959…6814</text>
                <circle cx="1470" cy="200" r={14 + tick * 26} fill="none" stroke="#58d6bd" strokeWidth="3" opacity={(1 - tick) * rise(lt, 5, 0.4)} />
                <circle cx="1470" cy="200" r="12" fill="#58d6bd" opacity={rise(lt, 5, 0.4)} />
                <text x="1440" y="160" className="bx-cron" opacity={rise(lt, 5, 0.4)}>Cron</text>
              </g>
              <g opacity={rise(lt, 2.4, 0.5)}>
                <line x1="560" y1="240" x2="1020" y2="240" stroke="#12302b" strokeWidth="3" markerEnd="url(#ah)" />
                <text x="790" y="215" textAnchor="middle" className="ar-t">events</text>
                {["JobFunded", "DeliverableSubmitted", "JobApproved", "JobDisputed"].map((e, i) => (
                  <text key={e} x="790" y={278 + i * 30} textAnchor="middle" className="ar-e" opacity={0.35 + 0.65 * clamp(1 - Math.abs(((lt * 0.6) % 4) - i))}>{e}</text>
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
      const d = (cur.to - cur.from) / 3;
      const i = Math.min(2, Math.floor(lt / d));
      const c = CODE[i];
      const llt = lt - i * d;
      body = (
        <div className="col pad">
          <Up t={lt} at={0.2} className="h2">Trust nothing, check everything.</Up>
          <div className="code" style={{ opacity: i < 2 ? Math.min(rise(llt, 0.05, 0.35), clamp((d - llt) / 0.3)) : rise(llt, 0.05, 0.35) }}>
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
        { src: "/vid/app-proof.jpg", url: "worklatch / job #1 (live data from Sepolia + Lasna)", until: 6.5, cap: "Job #1 on the live app: every step with its transaction", marks: [{ x: 410, y: 472, w: 470, h: 96, at: 3.2, label: "Cron tick, then paid" }] },
        { src: "/vid/rs-react.jpg", url: "lasna.reactscan.net / tx 0x89853c80…", until: 13.5, cap: "Reactscan: the react() triggered by Cron, one callback, confirmed on Sepolia", marks: [{ x: 586, y: 446, w: 650, h: 56, at: 8.2, label: "Cron LogRecord" }, { x: 178, y: 606, w: 1200, h: 90, at: 10.2, label: "callback confirmed" }] },
        { src: "/vid/bs-paid-internal.jpg", url: "eth-sepolia.blockscout.com / tx 0x1695b8fb…", until: 99, cap: "Blockscout: the escrow pays 0.001 ETH to the freelancer", marks: [{ x: 212, y: 486, w: 1134, h: 36, at: 15.2, label: "escrow → freelancer, 0.001 ETH" }] },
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
              <Browser src="/vid/bs-failed.jpg" url="first deployment / every release() call" style={{ width: 900 }}>
                <Mark x={210} y={444} w={1136} h={38} t={lt} at={3.4} label="Failed: out of gas, limit 57,542" />
              </Browser>
            </Up>
          </div>
          <div className="col gas-r">
            <Up t={lt} at={5.5} className="gas-n">
              <s>300,000</s> → 1,000,000
            </Up>
            <Up t={lt} at={6.3} className="gas-p">callback gas limit: the proxy keeps its share</Up>
            <Up t={lt} at={8.6} className="gas-test"><code>test_releaseFailsWith57kLikeOnSepolia</code> reproduces it</Up>
            <Up t={lt} at={11.2} className="gas-ok">Next run: paid on the first callback</Up>
          </div>
        </div>
      );
      break;
    case "tests":
      body = (
        <div className="split pad">
          <div className="col">
            <Up t={lt} at={0.1} className="big-n">31</Up>
            <Up t={lt} at={0.4} className="h2">Foundry tests, all passing</Up>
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
            <span>Escrow on Ethereum Sepolia <code>0xff94A5F9CF0b0B0b77b62B625b1D243A5D29e667</code></span>
            <span>Reactive on Lasna <code>0x1959FD38Ff664169D204179fAA41F974BD546814</code></span>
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
