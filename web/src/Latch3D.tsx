import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

/**
 * A brass latch holding one ETH coin, on a dark glossy stage. It is the product in one object:
 *   open      coin waits on the client's pad, bolt drawn back
 *   locked    coin sits in the latch, bolt shut, a glowing ring counts the window down
 *   approved  lamp turns green, payment on its way
 *   disputed  latch glows red and stays shut
 *   released  a pulse flies from the Reactive node, the bolt draws back, coin flies to the freelancer
 *   refunded  same pulse, coin flies home to the client
 *
 * mode="demo" loops through the three automatic outcomes for the landing page.
 * All geometry and textures are generated in code: nothing to download.
 */

export type LatchPose = "open" | "locked" | "approved" | "disputed" | "released" | "refunded";

type Props = {
  mode: "demo" | "live";
  pose?: LatchPose;
  /** 0..1 of the current window still left (live mode only). */
  progress?: number;
  ring?: "deliver" | "review" | "none";
  className?: string;
  label?: string;
};

type Step = { pose: LatchPose; ring: "deliver" | "review" | "none"; dur: number; caption: string; sweep?: boolean };
const DEMO: Step[] = [
  { pose: "open", ring: "none", dur: 1.8, caption: "The freelancer sends one link." },
  { pose: "locked", ring: "deliver", dur: 1.7, caption: "The client funds it once. The latch closes." },
  { pose: "locked", ring: "review", dur: 3.4, caption: "Work delivered. The review window runs down…", sweep: true },
  { pose: "released", ring: "none", dur: 3.0, caption: "Nobody objected, so Reactive opened the latch and paid." },
  { pose: "open", ring: "none", dur: 1.3, caption: "Next job." },
  { pose: "locked", ring: "review", dur: 1.6, caption: "Delivered. The client approves right away." },
  { pose: "approved", ring: "none", dur: 0.9, caption: "Approved." },
  { pose: "released", ring: "none", dur: 2.6, caption: "Approved: Reactive pays in seconds." },
  { pose: "open", ring: "none", dur: 1.3, caption: "Next job." },
  { pose: "locked", ring: "deliver", dur: 3.0, caption: "Funded, but the delivery deadline runs out…", sweep: true },
  { pose: "refunded", ring: "none", dur: 3.0, caption: "Missed deadline, so Reactive refunded the client." },
];

const HEX = {
  stage: "#0b1f1b",
  pine: "#17403a",
  brass: "#c99a3b",
  gold: "#f0c25a",
  teal: "#58d6bd",
  amber: "#ffb347",
  green: "#53e08f",
  red: "#ff5a47",
  slate: "#8fa39c",
};

function webglOk() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Fine horizontal streaks: reads as brushed metal once used as a roughness map. */
function brushedTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#808080";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) {
    const v = 90 + Math.random() * 90;
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.globalAlpha = 0.25 + Math.random() * 0.35;
    g.fillRect(Math.random() * 256, Math.random() * 256, 30 + Math.random() * 140, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function textTexture(text: string, w: number, h: number, font: string, color: string, bg?: string, spacing = 0) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
  }
  g.font = font;
  g.fillStyle = color;
  g.textAlign = "center";
  g.textBaseline = "middle";
  (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${spacing}px`;
  g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export default function Latch3D({ mode, pose = "open", progress = 1, ring = "none", className, label }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef({ pose, progress, ring });
  live.current = { pose, progress, ring };
  const [caption, setCaption] = useState(DEMO[0].caption);
  const [ok] = useState(webglOk);

  useEffect(() => {
    const el = host.current;
    if (!el || !ok) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

    // ---------------------------------------------------------------- renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    const dpr = Math.min(devicePixelRatio, 1.75);
    renderer.setPixelRatio(dpr);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(HEX.stage);
    scene.fog = new THREE.Fog(HEX.stage, 11, 21);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    (scene as THREE.Scene & { environmentIntensity?: number }).environmentIntensity = 0.55;

    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    const camBase = new THREE.Vector3(0, 1.6, 10.6);
    camera.position.copy(camBase);

    // lights: warm key from above, cool rim from behind, faint fill
    const key = new THREE.SpotLight("#ffe0a8", 90, 22, 0.55, 0.7, 1.4);
    key.position.set(2.5, 6.5, 5);
    key.target.position.set(0, -0.4, 0);
    scene.add(key, key.target);
    const rim = new THREE.DirectionalLight(HEX.teal, 2.6);
    rim.position.set(-4, 3, -5);
    scene.add(rim);
    scene.add(new THREE.HemisphereLight("#cfe8e1", "#0b1f1b", 0.35));

    // -------------------------------------------------------------- materials
    const brushed = brushedTexture();
    brushed.repeat.set(2, 1);
    const mHousing = new THREE.MeshPhysicalMaterial({
      color: HEX.pine, metalness: 0.55, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.18,
      emissive: new THREE.Color(0),
    });
    const mInset = new THREE.MeshStandardMaterial({ color: "#04100e", roughness: 0.85, metalness: 0.2 });
    const mBrass = new THREE.MeshPhysicalMaterial({ color: HEX.brass, metalness: 1, roughness: 0.32, roughnessMap: brushed, clearcoat: 0.5, clearcoatRoughness: 0.2 });
    const mGold = new THREE.MeshPhysicalMaterial({ color: HEX.gold, metalness: 1, roughness: 0.16, clearcoat: 1, emissive: new THREE.Color("#4a2e00"), emissiveIntensity: 0.35 });
    const mGoldDark = new THREE.MeshPhysicalMaterial({ color: "#a87a22", metalness: 1, roughness: 0.3 });
    const mPad = new THREE.MeshPhysicalMaterial({ color: "#163a34", metalness: 0.25, roughness: 0.6, clearcoat: 0.2, clearcoatRoughness: 0.6 });
    const glow = (hex: string, k: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), toneMapped: false });
    const mArc = glow(HEX.brass, 1.7);
    const mTrack = new THREE.MeshBasicMaterial({ color: "#2b5a52", transparent: true, opacity: 0.45 });
    const mLamp = glow(HEX.slate, 1);
    const mPadGlowL = glow(HEX.teal, 1.2);
    const mPadGlowR = glow(HEX.teal, 1.2);
    const mNodeCore = glow(HEX.teal, 2.2);
    const mNodeShell = new THREE.MeshBasicMaterial({ color: HEX.teal, wireframe: true, transparent: true, opacity: 0.55, toneMapped: false });
    const mBeam = new THREE.MeshBasicMaterial({ color: new THREE.Color(HEX.teal), transparent: true, opacity: 0.12, toneMapped: false, depthWrite: false });
    const mPulse = glow(HEX.teal, 5);

    // --------------------------------------------------------------- floor
    const floorY = -1.12;
    const reflector = new Reflector(new THREE.PlaneGeometry(40, 40), {
      textureWidth: Math.round(512 * dpr),
      textureHeight: Math.round(512 * dpr),
      color: new THREE.Color("#3d4a46"),
      clipBias: 0.003,
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.y = floorY;
    scene.add(reflector);
    // a dark, slightly see-through skin over the mirror so reflections read as polished stone
    const skinTex = (() => {
      const c = document.createElement("canvas");
      c.width = c.height = 256;
      const g = c.getContext("2d")!;
      const grd = g.createRadialGradient(128, 128, 10, 128, 128, 128);
      grd.addColorStop(0, "rgba(11,31,27,0.62)");
      grd.addColorStop(0.45, "rgba(11,31,27,0.86)");
      grd.addColorStop(1, "rgba(11,31,27,1)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 256, 256);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    })();
    const skin = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshBasicMaterial({ map: skinTex, transparent: true, depthWrite: false }));
    skin.rotation.x = -Math.PI / 2;
    skin.position.y = floorY + 0.003;
    scene.add(skin);

    // ------------------------------------------------------------------ rig
    const rig = new THREE.Group();
    scene.add(rig);

    const housing = new THREE.Mesh(new RoundedBoxGeometry(2.4, 1.4, 0.9, 8, 0.18), mHousing);
    rig.add(housing);
    const slot = new THREE.Mesh(new RoundedBoxGeometry(1.15, 0.12, 0.36, 4, 0.05), mInset);
    slot.position.set(0, 0.66, 0);
    rig.add(slot);
    const slotLip = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.018, 8, 4, Math.PI * 2), mBrass);
    slotLip.rotation.set(Math.PI / 2, 0, Math.PI / 4);
    slotLip.scale.set(1, 0.32, 1);
    slotLip.position.set(0, 0.705, 0);
    rig.add(slotLip);
    for (const [x, y] of [[-0.98, 0.5], [0.98, 0.5], [-0.98, -0.5], [0.98, -0.5]]) {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 28), mBrass);
      s.rotation.x = Math.PI / 2;
      s.position.set(x, y, 0.46);
      const cut = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.018, 0.02), mInset);
      cut.position.set(x, y, 0.49);
      cut.rotation.z = Math.random() * Math.PI;
      rig.add(s, cut);
    }
    // engraved brass name plate
    const plateTex = textTexture("WORKLATCH", 512, 96, "700 54px 'Bricolage Grotesque', 'Avenir Next', sans-serif", "#3b2a08", "#c99a3b", 10);
    const plate = new THREE.Mesh(
      new RoundedBoxGeometry(0.95, 0.19, 0.03, 3, 0.03),
      [mBrass, mBrass, mBrass, mBrass, new THREE.MeshPhysicalMaterial({ map: plateTex, metalness: 1, roughness: 0.35 }), mBrass],
    );
    plate.position.set(-0.3, 0.43, 0.46);
    rig.add(plate);
    // status lamp
    const lampBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 32), mBrass);
    lampBezel.rotation.x = Math.PI / 2;
    lampBezel.position.set(0.72, 0.43, 0.46);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.075, 24, 16), mLamp);
    lamp.position.set(0.72, 0.43, 0.49);
    const lampLight = new THREE.PointLight(HEX.amber, 0, 2.2, 2);
    lampLight.position.set(0.72, 0.45, 0.75);
    rig.add(lampBezel, lamp, lampLight);
    // bolt
    const guide = new THREE.Mesh(new RoundedBoxGeometry(1.55, 0.42, 0.2, 3, 0.07), mInset);
    guide.position.set(0.15, -0.1, 0.5);
    rig.add(guide);
    const bolt = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 1.75, 48), mBrass);
    shaft.rotation.z = Math.PI / 2;
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.03, 12, 40), mBrass);
    collar.rotation.y = Math.PI / 2;
    collar.position.x = -0.45;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.21, 40, 20), mBrass);
    knob.position.set(-0.88, 0, 0);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.46, 24), mBrass);
    handle.position.set(-0.3, 0.24, 0);
    const handleTip = new THREE.Mesh(new THREE.SphereGeometry(0.09, 24, 12), mBrass);
    handleTip.position.set(-0.3, 0.48, 0);
    bolt.add(shaft, collar, knob, handle, handleTip);
    bolt.position.set(0, -0.1, 0.62);
    rig.add(bolt);
    // keeper
    const keeper = new THREE.Group();
    keeper.add(new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.92, 0.72, 5, 0.12), mHousing));
    const kHole = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.64, 32), mInset);
    kHole.rotation.z = Math.PI / 2;
    kHole.position.set(-0.02, -0.05, 0.2);
    keeper.add(kHole);
    for (const y of [0.3, -0.36]) {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 24), mBrass);
      s.rotation.x = Math.PI / 2;
      s.position.set(0, y, 0.37);
      keeper.add(s);
    }
    keeper.position.set(1.78, -0.05, 0.25);
    rig.add(keeper);

    // pads: client (left), freelancer (right), with a glowing rim
    const padGeo = new THREE.CylinderGeometry(0.66, 0.72, 0.1, 64);
    const padRims: THREE.Object3D[] = [];
    const mkPad = (x: number, m: THREE.Material) => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(padGeo, mPad));
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.018, 8, 96), m);
      r.rotation.x = Math.PI / 2;
      r.position.y = 0.052;
      g.add(r);
      padRims.push(r);
      g.position.set(x, floorY + 0.05, 0.2);
      rig.add(g);
      return g;
    };
    mkPad(-2.75, mPadGlowL);
    mkPad(2.75, mPadGlowR);

    // countdown ring (drawRange sweeps along the tube)
    const circle = new THREE.EllipseCurve(0, 0, 1.85, 1.85, Math.PI / 2, Math.PI / 2 - Math.PI * 2, true);
    const path = new THREE.CatmullRomCurve3(circle.getPoints(160).map((p) => new THREE.Vector3(p.x, p.y, 0)));
    const track = new THREE.Mesh(new THREE.TubeGeometry(path, 160, 0.03, 8, false), mTrack);
    const arcGeo = new THREE.TubeGeometry(path, 160, 0.05, 8, false);
    const arc = new THREE.Mesh(arcGeo, mArc);
    const ringGroup = new THREE.Group();
    ringGroup.add(track, arc);
    ringGroup.position.set(0, 0, -0.8);
    rig.add(ringGroup);
    const arcIdx = arcGeo.index!.count;

    // coin with a raised rim and an engraved diamond
    const coin = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.12, 72), mGold);
    disc.rotation.x = Math.PI / 2;
    coin.add(disc);
    for (const z of [0.062, -0.062]) {
      const rr = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.025, 10, 72), mGold);
      rr.position.z = z;
      coin.add(rr);
      const top = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.22, 4), mGoldDark);
      top.position.set(0, 0.08, z);
      top.scale.z = 0.25;
      const bot = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.14, 4), mGoldDark);
      bot.rotation.z = Math.PI;
      bot.position.set(0, -0.11, z);
      bot.scale.z = 0.25;
      coin.add(top, bot);
    }
    rig.add(coin);

    // Reactive node + callback beam
    const node = new THREE.Group();
    node.add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 16), mNodeCore));
    const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 1), mNodeShell);
    node.add(shell);
    const nodeLabel = new THREE.Sprite(new THREE.SpriteMaterial({
      map: textTexture("Reactive", 256, 64, "600 34px 'IBM Plex Sans', sans-serif", "#9fe8d8"),
      transparent: true, depthWrite: false,
    }));
    nodeLabel.scale.set(1.0, 0.25, 1);
    nodeLabel.position.set(0, -0.52, 0);
    node.add(nodeLabel);
    node.position.set(-2.1, 2.05, -1.3);
    rig.add(node);
    const beamCurve = new THREE.QuadraticBezierCurve3(node.position.clone(), new THREE.Vector3(0.6, 3.1, -0.4), new THREE.Vector3(1.78, 0.5, 0.35));
    const beam = new THREE.Mesh(new THREE.TubeGeometry(beamCurve, 80, 0.012, 6, false), mBeam);
    rig.add(beam);
    const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 12), mPulse);
    pulse.visible = false;
    rig.add(pulse);

    // particle bursts
    const N = 90;
    const pGeo = new THREE.BufferGeometry();
    const pPos = new Float32Array(N * 3);
    const pVel = new Float32Array(N * 3);
    const pLife = new Float32Array(N);
    pGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
    const pMat = new THREE.PointsMaterial({ color: new THREE.Color(HEX.gold).multiplyScalar(3), size: 0.06, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const points = new THREE.Points(pGeo, pMat);
    rig.add(points);
    let burstAge = 9;
    const burst = (at: THREE.Vector3, hex: string) => {
      if (reduce) return;
      pMat.color.copy(new THREE.Color(hex).multiplyScalar(3));
      for (let i = 0; i < N; i++) {
        pPos.set([at.x, at.y, at.z], i * 3);
        const a = Math.random() * Math.PI * 2;
        const sp = 0.8 + Math.random() * 1.8;
        pVel.set([Math.cos(a) * sp * 0.7, 1.2 + Math.random() * 2.2, Math.sin(a) * sp * 0.5], i * 3);
        pLife[i] = 0.6 + Math.random() * 0.7;
      }
      burstAge = 0;
    };

    rig.rotation.set(0.1, -0.34, 0);

    // keep the floating Reactive node and its beam out of the floor reflection
    const reflect = reflector.onBeforeRender.bind(reflector);
    reflector.onBeforeRender = (...args: Parameters<typeof reflector.onBeforeRender>) => {
      const hide = [node, beam, pulse, ...padRims];
      const was = hide.map((o) => o.visible);
      hide.forEach((o) => (o.visible = false));
      reflect(...args);
      hide.forEach((o, i) => (o.visible = was[i]));
    };

    // ------------------------------------------------------------------ state
    const P = {
      client: new THREE.Vector3(-2.75, -0.45, 0.2),
      slot: new THREE.Vector3(0, 0.78, 0),
      freelancer: new THREE.Vector3(2.75, -0.45, 0.2),
    };
    let coinFrom = P.client.clone();
    let coinTo = P.client.clone();
    let flyT = 1;
    let flyDelay = 0;
    let currentPose: LatchPose | null = null;
    let shownPose: LatchPose = "open"; // what the bolt/lamp show (lags behind during a pulse)
    let pulseT = -1;
    let pendingPose: LatchPose | null = null;
    let boltX = -0.15;
    let arcFrac = 0;
    let arcFracTarget = 0;
    let disputeGlow = 0;
    const tilt = { x: 0, y: 0, tx: 0, ty: 0 };
    const lampTarget = new THREE.Color(HEX.slate);
    const lampNow = new THREE.Color(HEX.slate);

    const coinTargetFor = (p: LatchPose) =>
      p === "open" || p === "refunded" ? P.client : p === "released" ? P.freelancer : P.slot;

    const startFlight = (p: LatchPose, delay: number) => {
      const target = coinTargetFor(p);
      if (coinTo.equals(target)) return;
      coinFrom = coin.position.clone();
      coinTo = target.clone();
      flyT = 0;
      flyDelay = delay;
    };

    const applyPose = (p: LatchPose, animate: boolean) => {
      shownPose = p;
      if (!animate) {
        coinTo = coinTargetFor(p).clone();
        coin.position.copy(coinTo);
        flyT = 1;
      } else {
        startFlight(p, p === "released" || p === "refunded" ? 0.35 : 0);
      }
    };

    const setPose = (p: LatchPose) => {
      if (p === currentPose) return;
      const first = currentPose === null;
      const wasShut = currentPose === "locked" || currentPose === "approved" || currentPose === "disputed";
      currentPose = p;
      if (first || reduce) return applyPose(p, false);
      if ((p === "released" || p === "refunded") && wasShut) {
        // Reactive's callback travels in first, then the latch opens
        pendingPose = p;
        pulseT = 0;
        return;
      }
      pendingPose = null;
      pulseT = -1;
      applyPose(p, true);
    };

    let stepIdx = reduce ? 3 : 0;
    let stepT = 0;
    if (reduce && mode === "demo") setCaption(DEMO[3].caption);
    const demoStep = (dt: number) => {
      stepT += dt;
      if (stepT >= DEMO[stepIdx].dur) {
        stepT = 0;
        stepIdx = (stepIdx + 1) % DEMO.length;
        setCaption(DEMO[stepIdx].caption);
      }
      const cur = DEMO[stepIdx];
      setPose(cur.pose);
      return { ring: cur.ring, frac: cur.sweep ? 1 - stepT / cur.dur : cur.ring === "none" ? 0 : 1 };
    };

    // ------------------------------------------------------------ post-processing
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.45, 0.88);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    // ------------------------------------------------------------------ loop
    let raf = 0;
    let visible = true;
    let last = performance.now();
    const t0 = last;
    const tmp = new THREE.Vector3();

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (!visible || document.hidden) {
        last = now;
        return;
      }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - t0) / 1000;

      let ringKind: "deliver" | "review" | "none";
      if (mode === "demo") {
        const r = demoStep(reduce ? 0 : dt);
        ringKind = r.ring;
        arcFracTarget = r.frac;
      } else {
        setPose(live.current.pose);
        ringKind = live.current.ring;
        arcFracTarget = ringKind === "none" ? 0 : Math.max(0, Math.min(1, live.current.progress));
      }

      // callback pulse from the Reactive node to the keeper
      if (pulseT >= 0) {
        pulseT += dt / 0.8;
        pulse.visible = true;
        beamCurve.getPoint(Math.min(1, pulseT), tmp);
        pulse.position.copy(tmp);
        mBeam.opacity = 0.12 + 0.55 * Math.sin(Math.min(1, pulseT) * Math.PI);
        if (pulseT >= 1) {
          pulseT = -1;
          pulse.visible = false;
          burst(new THREE.Vector3(1.78, 0.5, 0.35), HEX.teal);
          if (pendingPose) applyPose(pendingPose, true);
          pendingPose = null;
        }
      } else {
        mBeam.opacity += (0.12 - mBeam.opacity) * 0.1;
      }

      const p = shownPose;
      const shut = p === "locked" || p === "disputed" || p === "approved";
      const k = reduce ? 1 : 1 - Math.exp(-dt * 7);
      boltX += ((shut ? 0.98 : -0.15) - boltX) * k;
      arcFrac += (arcFracTarget - arcFrac) * (reduce ? 1 : 1 - Math.exp(-dt * 10));
      disputeGlow += ((p === "disputed" ? 1 : 0) - disputeGlow) * k;

      bolt.position.x = boltX + (p === "disputed" && !reduce ? Math.sin(t * 40) * 0.016 * disputeGlow : 0);

      // ring
      arc.visible = ringKind !== "none" && arcFrac > 0.002;
      track.visible = ringKind !== "none";
      arc.geometry.setDrawRange(0, Math.floor((arcIdx * arcFrac) / 6) * 6);
      mArc.color.set(ringKind === "deliver" ? HEX.slate : HEX.brass).multiplyScalar(1.7);

      // lamp + housing tint
      lampTarget.set(p === "disputed" ? HEX.red : p === "approved" || p === "released" ? HEX.green : p === "locked" ? HEX.amber : p === "refunded" ? HEX.teal : HEX.slate);
      lampNow.lerp(lampTarget, k);
      const blink = p === "locked" && !reduce ? 0.65 + 0.35 * Math.sin(t * 3) : 1;
      mLamp.color.copy(lampNow).multiplyScalar(1.7 * blink);
      lampLight.color.copy(lampNow);
      lampLight.intensity = 0.9 * blink;
      mHousing.emissive.set(HEX.red).multiplyScalar(disputeGlow * (0.3 + 0.14 * Math.sin(t * 4)));

      // pads light up where the coin is
      const onR = coinTo.equals(P.freelancer) && flyT >= 1;
      const onL = coinTo.equals(P.client) && flyT >= 1 && p !== "open";
      mPadGlowR.color.set(onR ? HEX.green : HEX.teal).multiplyScalar(onR ? 2.2 : 0.8);
      mPadGlowL.color.set(HEX.teal).multiplyScalar(onL ? 2.2 : 0.8);

      // coin flight
      if (flyT < 1) {
        if (flyDelay > 0) flyDelay -= dt;
        else {
          flyT = Math.min(1, flyT + dt / 1.0);
          const e = flyT < 0.5 ? 2 * flyT * flyT : 1 - Math.pow(-2 * flyT + 2, 2) / 2;
          coin.position.lerpVectors(coinFrom, coinTo, e);
          coin.position.y += Math.sin(Math.PI * e) * 1.5;
          coin.rotation.y = e * Math.PI * 4;
          if (flyT >= 1) burst(coinTo.clone().setY(floorY + 0.15), coinTo.equals(P.slot) ? HEX.gold : coinTo.equals(P.freelancer) ? HEX.gold : HEX.teal);
        }
      } else {
        coin.rotation.y = reduce ? 0 : Math.sin(t * 0.9) * 0.55;
        coin.position.y = coinTo.y + (reduce ? 0 : Math.sin(t * 1.6) * 0.05);
      }
      if (coinTo.equals(P.slot) && flyT >= 1) coin.position.y = P.slot.y - 0.2 + (reduce ? 0 : Math.sin(t * 1.6) * 0.02);

      // particles
      if (burstAge < 2) {
        burstAge += dt;
        for (let i = 0; i < N; i++) {
          pVel[i * 3 + 1] -= 5.5 * dt;
          pPos[i * 3] += pVel[i * 3] * dt;
          pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt;
          pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
        }
        pGeo.attributes.position.needsUpdate = true;
        pMat.opacity = Math.max(0, 1 - burstAge / 1.1);
      }

      // node spin, idle float, pointer tilt, slow camera sway
      shell.rotation.y += dt * 0.6;
      shell.rotation.x += dt * 0.25;
      node.position.y = 2.05 + (reduce ? 0 : Math.sin(t * 1.3) * 0.06);
      tilt.x += (tilt.tx - tilt.x) * (1 - Math.exp(-dt * 4));
      tilt.y += (tilt.ty - tilt.y) * (1 - Math.exp(-dt * 4));
      rig.rotation.x = 0.1 + tilt.y * 0.1;
      rig.rotation.y = -0.34 + tilt.x * 0.28;
      rig.position.y = reduce ? 0 : Math.sin(t * 0.8) * 0.035;
      const sway = reduce ? 0 : Math.sin(t * 0.18) * 0.35;
      camera.position.set(camBase.x + sway, camBase.y, camBase.z);
      camera.lookAt(0, 0.1, 0);

      composer.render();
    };
    raf = requestAnimationFrame(frame);

    // ------------------------------------------------------------ sizing / events
    const resize = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      bloom.resolution.set(w, h);
      camera.aspect = w / h;
      camBase.z = w / h < 1.5 ? 10.6 * (1.5 / (w / h)) ** 0.9 : 10.6;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting), { threshold: 0.01 });
    io.observe(el);

    const onMove = (e: PointerEvent) => {
      if (reduce) return;
      const r = el.getBoundingClientRect();
      tilt.tx = ((e.clientX - r.left) / r.width) * 2 - 1;
      tilt.ty = ((e.clientY - r.top) / r.height) * 2 - 1;
    };
    const onLeave = () => {
      tilt.tx = 0;
      tilt.ty = 0;
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
      reflector.dispose();
      [brushed, plateTex, skinTex].forEach((x) => x.dispose());
      envTex.dispose();
      pmrem.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [mode, ok]);

  return (
    <figure className={`latch3d ${className ?? ""}`}>
      <div ref={host} className="latch3d-stage" role="img" aria-label={label ?? (mode === "demo" ? caption : `Job state: ${pose}`)}>
        {!ok && <img src="./latch.svg" alt="" className="latch3d-fallback" />}
      </div>
      <figcaption className="latch3d-cap">
        <span>Client</span>
        {mode === "demo" ? <em aria-live="polite">{caption}</em> : <em>{label}</em>}
        <span>Freelancer</span>
      </figcaption>
    </figure>
  );
}
