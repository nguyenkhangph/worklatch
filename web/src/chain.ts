import {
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
import { baseSepolia, sepolia } from "viem/chains";
import escrowAbi from "./abi/WorkLatchEscrow";
import reactiveAbi from "./abi/WorkLatchReactive";

export { escrowAbi, reactiveAbi };

export type Config = {
  destChainId: number;
  destRpc: string;
  escrow: Address;
  lasnaRpc: string;
  reactive: Address;
};

export const lasna = defineChain({
  id: 5318007,
  name: "Reactive Lasna",
  nativeCurrency: { name: "lREACT", symbol: "lREACT", decimals: 18 },
  rpcUrls: { default: { http: ["https://lasna-rpc.rnk.dev/"] } },
  blockExplorers: { default: { name: "Reactscan", url: "https://lasna.reactscan.net" } },
});

const KNOWN = { [baseSepolia.id]: baseSepolia, [sepolia.id]: sepolia, [lasna.id]: lasna } as const;

export const PROXY: Record<number, Address> = {
  84532: "0x476F44b11F5C942c58f4c8E3d0300E5710743585",
  11155111: "0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4",
  5318007: "0x8888888888888888888888888888888888888888",
};
export const SYSTEM: Address = "0x8888888888888888888888888888888888888888";

export type Ctx = {
  cfg: Config;
  dest: PublicClient;
  rnk: PublicClient;
  destChain: (typeof KNOWN)[keyof typeof KNOWN];
};

export async function loadCtx(): Promise<Ctx> {
  const res = await fetch("./config.json", { cache: "no-store" });
  if (!res.ok) throw new Error("config.json is missing. Run scripts/deploy.sh first.");
  const cfg = (await res.json()) as Config;
  const destChain = KNOWN[cfg.destChainId as keyof typeof KNOWN];
  if (!destChain) throw new Error(`Unsupported destination chain ${cfg.destChainId}`);
  return {
    cfg,
    destChain,
    dest: createPublicClient({ chain: destChain, transport: http(cfg.destRpc) }) as PublicClient,
    rnk: createPublicClient({ chain: lasna, transport: http(cfg.lasnaRpc) }) as PublicClient,
  };
}

export const isZero = (a?: string) => !a || /^0x0{40}$/i.test(a);

export function explorerTx(chainId: number, hash: string) {
  if (chainId === lasna.id) return `https://lasna.reactscan.net/tx/${hash}`;
  if (chainId === 84532) return `https://sepolia.basescan.org/tx/${hash}`;
  if (chainId === 11155111) return `https://sepolia.etherscan.io/tx/${hash}`;
  return "#";
}
export function explorerAddr(chainId: number, a: string) {
  if (chainId === lasna.id) return `https://lasna.reactscan.net/address/${a}`;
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
};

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
  return { ...j, id, status: STATUS[j.status] };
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
