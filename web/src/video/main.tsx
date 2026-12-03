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
import Latch3D from "../Latch3D";
import { Fork } from "../Fork";
import { Backdrop } from "../App";

/**
 * /brag composition for WorkLatch. 1920x1080, 21 s, every frame a pure function of t.
 * Time comes from performance.now(), which the capture script drives with a fake clock.
 */

const SCENES = [
  { id: "hook", from: 0, to: 3 },
  { id: "reveal", from: 3, to: 10 },
  { id: "fork", from: 10, to: 13.5 },
  { id: "proof", from: 13.5, to: 17 },
  { id: "outro", from: 17, to: 21 },
] as const;

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x: number) => 1 - Math.pow(1 - clamp(x), 3);

/** 0 → 1 over [a, a + d] with an ease-out. */
const rise = (t: number, a: number, d = 0.45) => ease((t - a) / d);

/** Scene opacity: dip in over 0.25 s after `from`, dip out over 0.25 s before `to`. */
function sceneAlpha(t: number, from: number, to: number, first = false, last = false) {
  const inA = first ? 1 : clamp((t - from) / 0.25);
  const outA = last ? 1 : clamp((to - t) / 0.25);
  return Math.min(inA, outA);
}

function Line({ t, at, children, className }: { t: number; at: number; children: React.ReactNode; className?: string }) {
  const p = rise(t, at, 0.5);
  return (
    <div className={className} style={{ opacity: p, transform: `translateY(${(1 - p) * 28}px)` }}>
      {children}
    </div>
  );
}

const PROOF = [
  {
    step: "Client funded",
    rows: [
      ["Sepolia", "0x55604d27…21d7"],
      ["Lasna react()", "0x42d8407a…1e41"],
    ],
  },
  {
    step: "Work submitted",
    rows: [
      ["Sepolia", "0x4e365759…c067"],
      ["Lasna react()", "0xf5e83289…f64a"],
    ],
  },
  {
    step: "Deadline reached, Reactive requested release on a Cron tick",
    rows: [
      ["Trigger", "Cron heartbeat on Lasna, no transaction from anyone"],
      ["Lasna react()", "0x89853c80…1e8f"],
      ["Callback", "0x1695b8fb…fd29"],
      ["getCallBackLogs", "verified: one callback, to the escrow"],
    ],
  },
];

function Video() {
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

  const on = (id: (typeof SCENES)[number]["id"]) => {
    const s = SCENES.find((x) => x.id === id)!;
    return t >= s.from && t < s.to;
  };
  const alpha = (id: (typeof SCENES)[number]["id"]) => {
    const i = SCENES.findIndex((x) => x.id === id);
    const s = SCENES[i];
    return sceneAlpha(t, s.from, s.to, i === 0, i === SCENES.length - 1);
  };

  // the latch runs underneath the hook from 0.3 s so its pulse lands on the 8.0 s beat
  const latchMounted = t >= 0.3;
  const latchVisible = t >= 0.3 && t < 10;

  return (
    <div className="stage">
      {/* paper world: hook, fork, proof */}
      <div className="paper" style={{ opacity: on("hook") || on("fork") || on("proof") ? 1 : 0 }}>
        <Backdrop />
      </div>

      {/* scene 2 sits under the hook from 0.3 s so the 3D timeline is already running */}
      {latchMounted && (
        <section className="scene reveal" style={{ display: latchVisible ? "block" : "none", opacity: alpha("reveal"), zIndex: 1 }}>
          <Latch3D mode="demo" className="vid-latch" />
          <div className="reveal-mark" style={{ opacity: rise(t, 3.3, 0.6) }}>
            <img src="/latch.svg" alt="" /> WorkLatch
          </div>
        </section>
      )}

      <section className="scene hook" style={{ display: on("hook") ? "flex" : "none", opacity: alpha("hook"), zIndex: 2 }}>
        <Line t={t} at={0.1} className="hook-a">Your client went quiet.</Line>
        <Line t={t} at={1.2} className="hook-b">You still got paid.</Line>
      </section>

      <section className="scene fork-s" style={{ display: on("fork") ? "flex" : "none", opacity: alpha("fork"), zIndex: 2 }}>
        <Line t={t} at={10.1} className="h2">Four ways out. None need a button.</Line>
        <div className="fork-card" style={{ opacity: rise(t, 10.35, 0.5) }}>
          <Fork status="Submitted" />
        </div>
      </section>

      <section className="scene proof-s" style={{ display: on("proof") ? "flex" : "none", opacity: alpha("proof"), zIndex: 2 }}>
        <Line t={t} at={13.6} className="h2">Every step is on-chain.</Line>
        <ol className="chain vid-chain">
          {PROOF.map((p, i) => {
            const a = rise(t, 14 + i * 0.5, 0.4);
            return (
              <li key={p.step} style={{ opacity: a, transform: `translateX(${(1 - a) * -24}px)` }}>
                <span className="step">{p.step}</span>
                {p.rows.map(([k, v]) => (
                  <span key={k} className={`lane ${k === "getCallBackLogs" ? "ok" : ""}`}>
                    <em>{k}</em>
                    {v.startsWith("0x") ? <code>{v}</code> : <span>{v}</span>}
                    {k === "Callback" && <b className="ok"> paid</b>}
                  </span>
                ))}
              </li>
            );
          })}
        </ol>
      </section>

      <section className="scene outro" style={{ display: on("outro") ? "flex" : "none", opacity: alpha("outro"), zIndex: 2 }}>
        <div className="outro-mark" style={{ opacity: rise(t, 17.1, 0.5), transform: `scale(${0.9 + 0.1 * rise(t, 17.1, 0.6)})` }}>
          <img src="/latch.svg" alt="" />
        </div>
        <Line t={t} at={17.3} className="outro-name">WorkLatch</Line>
        <Line t={t} at={17.6} className="outro-tag">Escrow that pays itself.</Line>
        <Line t={t} at={18.1} className="outro-by">Built on Reactive Network</Line>
      </section>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Video />);
