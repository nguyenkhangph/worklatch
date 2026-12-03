import { useId, useState } from "react";
import type { StatusName } from "./chain";

/**
 * The job's life as a latch with four ways out. Travelled edges are ink with a light
 * running along them, edges that can still happen are brass with coins flowing toward
 * each outcome that pays someone (a red lock toward the dispute, which pays no one), edges that can no longer happen fade out.
 */
type Edge = { id: string; d: string };
const E: Edge[] = [
  { id: "open-fund", d: "M70 96 H190" },
  { id: "fund-sub", d: "M250 96 H380" },
  { id: "fund-ref", d: "M220 120 V176 H560" },
  { id: "sub-app", d: "M440 96 C500 96 500 30 560 30" },
  { id: "sub-sil", d: "M440 96 H560" },
  { id: "sub-dis", d: "M440 96 C500 96 500 140 560 140" },
];

type Node = { id: string; x: number; y: number; label: string; sub?: string; end?: boolean; tone?: "paid" | "locked" | "back" };
const N: Node[] = [
  { id: "open", x: 40, y: 96, label: "Link sent" },
  { id: "fund", x: 220, y: 96, label: "Funded" },
  { id: "sub", x: 410, y: 96, label: "Submitted" },
  { id: "app", x: 560, y: 30, label: "Approved", sub: "paid now", end: true, tone: "paid" },
  { id: "sil", x: 560, y: 96, label: "Silent", sub: "paid when the window ends", end: true, tone: "paid" },
  { id: "dis", x: 560, y: 140, label: "Disputed", sub: "auto-pay blocked", end: true, tone: "locked" },
  { id: "ref", x: 560, y: 176, label: "Not delivered", sub: "client refunded", end: true, tone: "back" },
];

function Coin({ path, dur, begin }: { path: string; dur: number; begin: number }) {
  return (
    <g className="fcoin" opacity="0">
      <circle r="7.5" className="fcoin-disc" />
      <circle r="5.6" className="fcoin-rim" />
      <path d="M0 -4.2 L2.6 0 L0 4.2 L-2.6 0 Z" className="fcoin-gem" />
      <animateMotion dur={`${dur}s`} begin={`${begin}s`} repeatCount="indefinite" rotate="0" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.45 0 0.35 1">
        <mpath href={`#${path}`} />
      </animateMotion>
      <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.12;0.82;1" dur={`${dur}s`} begin={`${begin}s`} repeatCount="indefinite" />
    </g>
  );
}

function Lock({ path, dur, begin }: { path: string; dur: number; begin: number }) {
  return (
    <g className="flock" opacity="0">
      <path d="M-3.6 -1 V-3.4 A3.6 3.6 0 0 1 3.6 -3.4 V-1" className="flock-shackle" />
      <rect x="-5.4" y="-1.4" width="10.8" height="8" rx="1.8" className="flock-body" />
      <animateMotion dur={`${dur}s`} begin={`${begin}s`} repeatCount="indefinite" calcMode="spline" keyPoints="0;1" keyTimes="0;1" keySplines="0.45 0 0.35 1">
        <mpath href={`#${path}`} />
      </animateMotion>
      <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.12;0.82;1" dur={`${dur}s`} begin={`${begin}s`} repeatCount="indefinite" />
    </g>
  );
}

function Spark({ path, dur, begin }: { path: string; dur: number; begin: number }) {
  return (
    <circle r="3.2" className="fspark" opacity="0">
      <animateMotion dur={`${dur}s`} begin={`${begin}s`} repeatCount="indefinite">
        <mpath href={`#${path}`} />
      </animateMotion>
      <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.15;0.8;1" dur={`${dur}s`} begin={`${begin}s`} repeatCount="indefinite" />
    </circle>
  );
}

export function Fork({ status, releaseReason }: { status: StatusName; releaseReason?: number }) {
  const uid = useId().replace(/:/g, "");
  const [reduce] = useState(() => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const done = new Set<string>();
  const live = new Set<string>();
  const reached = new Set<string>(["open"]);
  const go = (...ids: string[]) => ids.forEach((i) => done.add(i));
  let current = "open";

  switch (status) {
    case "Open":
      live.add("open-fund");
      break;
    case "Funded":
      go("open-fund");
      live.add("fund-sub").add("fund-ref");
      reached.add("fund");
      current = "fund";
      break;
    case "Submitted":
      go("open-fund", "fund-sub");
      live.add("sub-app").add("sub-sil").add("sub-dis");
      reached.add("fund").add("sub");
      current = "sub";
      break;
    case "Approved":
      go("open-fund", "fund-sub", "sub-app");
      reached.add("fund").add("sub").add("app");
      current = "app";
      break;
    case "Disputed":
      go("open-fund", "fund-sub", "sub-dis");
      reached.add("fund").add("sub").add("dis");
      current = "dis";
      break;
    case "Released": {
      // releaseReason: 0 approved, 1 review expired, 2 client conceded a dispute, 3 fallback, 4 split
      go("open-fund", "fund-sub");
      reached.add("fund").add("sub");
      current = "sub";
      const path = releaseReason === 0 ? "app" : releaseReason === 1 || releaseReason === 3 ? "sil" : releaseReason === 2 || releaseReason === 4 ? "dis" : undefined;
      if (path) {
        go(`sub-${path}`);
        reached.add(path);
        current = path;
      }
      break;
    }
    case "Refunded":
      if (releaseReason === 9) {
        go("open-fund", "fund-sub", "sub-dis");
        reached.add("fund").add("sub").add("dis");
        current = "dis";
      } else {
        go("open-fund", "fund-ref");
        reached.add("fund").add("ref");
        current = "ref";
      }
      break;
  }
  const settled = status === "Released" || status === "Refunded" || status === "Cancelled";
  const cls = (id: string) => (done.has(id) ? "edge done" : live.has(id) ? "edge live" : "edge off");
  const pid = (id: string) => `${uid}-${id}`;
  const liveIds = E.filter((e) => live.has(e.id)).map((e) => e.id);
  const doneIds = E.filter((e) => done.has(e.id)).map((e) => e.id);

  return (
    <div className="forkwrap">
      <svg className="fork" viewBox="0 0 800 210" role="img" aria-label={`Job status: ${status}`}>
        <defs>
          <filter id={`${uid}-glow`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="2.4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {E.map((e) => (
          <path key={e.id} id={pid(e.id)} d={e.d} className={cls(e.id)} />
        ))}

        {!reduce && (
          <g filter={`url(#${uid}-glow)`}>
            {/* light runs along the path already travelled */}
            {doneIds.map((id, i) => (
              <Spark key={`s-${id}`} path={pid(id)} dur={1.8} begin={i * 0.5} />
            ))}
            {/* coins flow toward every outcome that can still happen */}
            {liveIds.flatMap((id, i) =>
              [0, 1].map((k) =>
                id === "sub-dis" ? (
                  <Lock key={`l-${id}-${k}`} path={pid(id)} dur={2.8} begin={i * 0.55 + k * 1.4} />
                ) : (
                  <Coin key={`c-${id}-${k}`} path={pid(id)} dur={2.8} begin={i * 0.55 + k * 1.4} />
                ),
              ),
            )}
          </g>
        )}

        {N.map((n) => {
          const on = reached.has(n.id);
          const isCur = n.id === current && !(settled && !n.end);
          return (
            <g key={n.id} className={`node ${on ? "on" : ""} ${n.tone && on ? `tone-${n.tone}` : ""}`} transform={`translate(${n.x} ${n.y})`}>
              {isCur && !reduce && (
                <circle r={n.end ? 6 : 9} className="halo">
                  <animate attributeName="r" values={n.end ? "6;16" : "9;22"} dur="1.8s" repeatCount="indefinite" />
                  <animate attributeName="opacity" values="0.55;0" dur="1.8s" repeatCount="indefinite" />
                </circle>
              )}
              <circle r={n.end ? 6 : 9} />
              <text x={n.end ? 14 : 0} y={n.end ? 5 : -18} textAnchor={n.end ? "start" : "middle"}>
                <tspan className="nlabel">{n.label}</tspan>
                {n.sub && (
                  <tspan className="nsub" dx={8}>
                    {n.sub}
                  </tspan>
                )}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
