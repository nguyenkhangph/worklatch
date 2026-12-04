import {
  formatUnits,
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  http,
  type Address,
  type Hash,
  type PublicClient,
  type WalletClient,
} from "viem";
import { base, baseSepolia, sepolia } from "viem/chains";
import escrowAbi from "./abi/WorkLatchEscrow";
import reactiveAbi from "./abi/WorkLatchReactive";

export { escrowAbi, reactiveAbi };

export type Config = {
  destChainId: number;
  destRpc: string;
  escrow: Address;
  lasnaRpc: string; // Reactive RPC (Lasna testnet or Reactive mainnet)
  reactive: Address;
  reactiveChainId?: number; // 5318007 (default) or 1597
  usdc?: Address; // v3 deployments: USDC jobs offered in the form
};

/** Which deployment the page shows. `?net=mainnet` loads config.mainnet.json (Base + Reactive
 *  mainnet, v3 with USDC); anything else is the v2 testnet deployment. */
export const NET = new URLSearchParams(location.search).get("net") === "mainnet" ? "mainnet" : "testnet";
export function netHref(net: "mainnet" | "testnet", hash = location.hash) {
  return `${location.pathname}${net === "mainnet" ? "?net=mainnet" : ""}${hash}`;
}

export const lasna = defineChain({
  id: 5318007,
  name: "Reactive Lasna",
  nativeCurrency: { name: "lREACT", symbol: "lREACT", decimals: 18 },
  rpcUrls: { default: { http: ["https://lasna-rpc.rnk.dev/"] } },
  blockExplorers: { default: { name: "Reactscan", url: "https://lasna.reactscan.net" } },
});

export const reactiveMainnet = defineChain({
  id: 1597,
  name: "Reactive Mainnet",
  nativeCurrency: { name: "REACT", symbol: "REACT", decimals: 18 },
  rpcUrls: { default: { http: ["https://mainnet-rpc.rnk.dev/"] } },
  blockExplorers: { default: { name: "Reactscan", url: "https://reactscan.net" } },
});

const KNOWN = { [baseSepolia.id]: baseSepolia, [sepolia.id]: sepolia, [base.id]: base, [lasna.id]: lasna } as const;
const REACTIVE = { [lasna.id]: lasna, [reactiveMainnet.id]: reactiveMainnet } as const;

export const PROXY: Record<number, Address> = {
  84532: "0x476F44b11F5C942c58f4c8E3d0300E5710743585",
  11155111: "0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4",
  8453: "0xCc780DdE33f56f55dE778D42c930959374a4a068",
  5318007: "0x8888888888888888888888888888888888888888",
  1597: "0x8888888888888888888888888888888888888888",
};
export const SYSTEM: Address = "0x8888888888888888888888888888888888888888";

export type Ctx = {
  cfg: Config;
  dest: PublicClient;
  rnk: PublicClient;
  destChain: (typeof KNOWN)[keyof typeof KNOWN];
  /** Reactive side: chain id (5318007 Lasna / 1597 mainnet) and its gas token symbol. */
  rChainId: number;
  rSym: string;
  rName: string;
};

export async function loadCtx(): Promise<Ctx> {
  const res = await fetch(NET === "mainnet" ? "./config.mainnet.json" : "./config.json", { cache: "no-store" });
  if (!res.ok) throw new Error("config.json is missing. Run scripts/deploy.sh first.");
  const cfg = (await res.json()) as Config;
  const destChain = KNOWN[cfg.destChainId as keyof typeof KNOWN];
  if (!destChain) throw new Error(`Unsupported destination chain ${cfg.destChainId}`);
  const rChain = REACTIVE[(cfg.reactiveChainId ?? lasna.id) as keyof typeof REACTIVE] ?? lasna;
  return {
    cfg,
    destChain,
    rChainId: rChain.id,
    rSym: rChain.nativeCurrency.symbol,
    rName: rChain.id === lasna.id ? "Lasna" : "Reactive mainnet",
    dest: createPublicClient({ chain: destChain, transport: http(cfg.destRpc) }) as PublicClient,
    rnk: createPublicClient({ chain: rChain, transport: http(cfg.lasnaRpc) }) as PublicClient,
  };
}

export const isZero = (a?: string) => !a || /^0x0{40}$/i.test(a);

export function explorerTx(chainId: number, hash: string) {
  if (chainId === lasna.id) return `https://lasna.reactscan.net/tx/${hash}`;
  if (chainId === 1597) return `https://reactscan.net/tx/${hash}`;
  if (chainId === 8453) return `https://basescan.org/tx/${hash}`;
  if (chainId === 84532) return `https://sepolia.basescan.org/tx/${hash}`;
  if (chainId === 11155111) return `https://sepolia.etherscan.io/tx/${hash}`;
  return "#";
}
export function explorerAddr(chainId: number, a: string) {
  if (chainId === lasna.id) return `https://lasna.reactscan.net/address/${a}`;
  if (chainId === 1597) return `https://reactscan.net/address/${a}`;
  if (chainId === 8453) return `https://basescan.org/address/${a}`;
  if (chainId === 84532) return `https://sepolia.basescan.org/address/${a}`;
  return `https://sepolia.etherscan.io/address/${a}`;
}

// ---------------------------------------------------------------- wallet

type Eip1193 = { request: (a: { method: string; params?: unknown[] }) => Promise<unknown>; on?: (e: string, f: (...a: unknown[]) => void) => void };
declare global {
  interface Window {
    ethereum?: Eip1193;
  }
}

export async function connectWallet(): Promise<{ wallet: WalletClient; account: Address }> {
  if (!window.ethereum) throw new Error("No browser wallet found. Install MetaMask or Rabby.");
  const wallet = createWalletClient({ transport: custom(window.ethereum) });
  const [account] = await wallet.requestAddresses();
  return { wallet, account };
}

export async function ensureChain(ctx: Ctx) {
  const eth = window.ethereum!;
  const hex = `0x${ctx.cfg.destChainId.toString(16)}`;
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  } catch (e) {
    const code = (e as { code?: number }).code;
    if (code !== 4902) throw e;
    const c = ctx.destChain;
    await eth.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: hex,
          chainName: c.name,
          nativeCurrency: c.nativeCurrency,
          rpcUrls: [ctx.cfg.destRpc],
          blockExplorerUrls: c.blockExplorers ? [c.blockExplorers.default.url] : [],
        },
      ],
    });
  }
}

/** Send an escrow write and wait for the receipt. Remembers the tx hash per job. */
export async function sendEscrow(
  ctx: Ctx,
  account: Address,
  functionName: string,
  args: readonly unknown[],
  value?: bigint,
): Promise<Hash> {
  await ensureChain(ctx);
  const wallet = createWalletClient({ chain: ctx.destChain, transport: custom(window.ethereum!) });
  const hash = await wallet.writeContract({
    address: ctx.cfg.escrow,
    abi: escrowAbi,
    functionName: functionName as never,
    args: args as never,
    account,
    value,
    chain: ctx.destChain,
  } as never);
  const rc = await ctx.dest.waitForTransactionReceipt({ hash });
  if (rc.status !== "success") throw new Error(`Transaction reverted: ${hash}`);
  return hash;
}

export const erc20Abi = [
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "s", type: "address" }, { name: "a", type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "allowance", stateMutability: "view", inputs: [{ name: "o", type: "address" }, { name: "s", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
] as const;

/** Approve the escrow to pull `amount` of `token` if the allowance is short. */
export async function ensureAllowance(ctx: Ctx, account: Address, token: Address, amount: bigint) {
  const have = (await ctx.dest.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [account, ctx.cfg.escrow] })) as bigint;
  if (have >= amount) return;
  await ensureChain(ctx);
  const wallet = createWalletClient({ chain: ctx.destChain, transport: custom(window.ethereum!) });
  const hash = await wallet.writeContract({ address: token, abi: erc20Abi, functionName: "approve", args: [ctx.cfg.escrow, amount], account, chain: ctx.destChain } as never);
  const rc = await ctx.dest.waitForTransactionReceipt({ hash });
  if (rc.status !== "success") throw new Error(`Approve reverted: ${hash}`);
}

export type Money = { symbol: string; decimals: number };
const moneyCache = new Map<string, Promise<Money>>();
/** Symbol and decimals a job is paid in: the chain's native coin, or its ERC-20. */
export function moneyOf(ctx: Ctx, token: Address): Promise<Money> {
  if (isZero(token)) return Promise.resolve({ symbol: ctx.destChain.nativeCurrency.symbol, decimals: 18 });
  const k = `${ctx.cfg.destChainId}:${token.toLowerCase()}`;
  if (!moneyCache.has(k))
    moneyCache.set(
      k,
      Promise.all([
        ctx.dest.readContract({ address: token, abi: erc20Abi, functionName: "symbol" }) as Promise<string>,
        ctx.dest.readContract({ address: token, abi: erc20Abi, functionName: "decimals" }) as Promise<number>,
      ]).then(([symbol, decimals]) => ({ symbol, decimals: Number(decimals) })),
    );
  return moneyCache.get(k)!;
}

// ------------------------------------------------------------- job model

export const STATUS = [
  "None",
  "Open",
  "Funded",
  "Submitted",
  "Approved",
  "Disputed",
  "Released",
  "Refunded",
  "Cancelled",
] as const;
export type StatusName = (typeof STATUS)[number];

export type Job = {
  id: bigint;
  freelancer: Address;
  client: Address;
  amount: bigint;
  deliverWindow: bigint;
  reviewWindow: bigint;
  deliverDeadline: bigint;
  reviewDeadline: bigint;
  status: StatusName;
  termsHash: Hash;
  workHash: Hash;
  /** v3: ERC-20 the job is paid in; zero address for native ETH (and on v2 contracts). */
  token: Address;
  money: Money;
};

export const ZERO: Address = "0x0000000000000000000000000000000000000000";

export async function readJob(ctx: Ctx, id: bigint): Promise<Job> {
  const j = (await ctx.dest.readContract({
    address: ctx.cfg.escrow,
    abi: escrowAbi,
    functionName: "getJob",
    args: [id],
  })) as {
    freelancer: Address;
    client: Address;
    amount: bigint;
    deliverWindow: bigint;
    reviewWindow: bigint;
    deliverDeadline: bigint;
    reviewDeadline: bigint;
    status: number;
    termsHash: Hash;
    workHash: Hash;
  };
  // v2 escrows have no jobToken(): treat as ETH
  const token = (await ctx.dest
    .readContract({ address: ctx.cfg.escrow, abi: escrowAbi, functionName: "jobToken", args: [id] })
    .catch(() => ZERO)) as Address;
  const money = await moneyOf(ctx, token);
  return { ...j, id, status: STATUS[j.status], token, money };
}

export function short(a?: string, n = 6) {
  if (!a) return "";
  return `${a.slice(0, n)}…${a.slice(-4)}`;
}

export function humanSeconds(s: number) {
  if (s <= 0) return "0 s";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (d) return h ? `${d} d ${h} h` : `${d} d`;
  if (h) return m ? `${h} h ${m} min` : `${h} h`;
  if (m) return sec ? `${m} min ${sec} s` : `${m} min`;
  return `${sec} s`;
}

/** "1.5 USDC" / "0.001 ETH" for an amount in a job's currency. */
export function fmtMoney(v: bigint, m: Money) {
  const n = Number(formatUnits(v, m.decimals));
  return `${n.toLocaleString("en-US", { maximumFractionDigits: m.decimals > 6 ? 6 : m.decimals })} ${m.symbol}`;
}

/** True once config.mainnet.json names a deployed escrow: until then the network switch and
 *  the mainnet links stay hidden. */
export const mainnetReady: Promise<boolean> = fetch("./config.mainnet.json", { cache: "no-store" })
  .then((r) => (r.ok ? r.json() : undefined))
  .then((c?: Config) => !!c && !isZero(c.escrow))
  .catch(() => false);
