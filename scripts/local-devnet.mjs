// Local rehearsal of the full WorkLatch loop, no testnet needed.
//
// Starts two anvil chains:
//   :8545  chain 84532   "Base Sepolia"  WorkLatchEscrow
//   :8546  chain 5318007 "Lasna"         WorkLatchReactive + mock system contract at 0x8888…8888
// and then plays the part of Reactive Network itself: it forwards every escrow log to
// react(), emits a Cron10 tick every 10 s while the reactive contract is subscribed, and
// delivers each requested callback through the (impersonated) callback proxy, overwriting
// the first payload argument with the reactive contract address like the real proxy.
//
// Usage (from repo root, after `forge build` in contracts/):
//   node scripts/local-devnet.mjs
// It writes web/public/config.json for the local chains and prints two funded test keys.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(root, "web/package.json"));
const viem = require("viem");
const { privateKeyToAccount } = require("viem/accounts");
const { createPublicClient, createWalletClient, http, encodeFunctionData, decodeFunctionData, defineChain, parseEther } = viem;

const ANVIL = process.env.ANVIL ?? `${process.env.HOME}/.foundry/bin/anvil`;
const SYSTEM = "0x8888888888888888888888888888888888888888";
const PROXY = "0x476F44b11F5C942c58f4c8E3d0300E5710743585";
const CRON_EMITTER = "0x0000000000000000000000000000000000fffFfF";
const CRON10 = 0x04463f7c1651e6b9774d7f85c85bb94654e3c46ca79b0c16fb16d4183307b687n;
// anvil's default dev accounts #0 and #2 (public test keys, never use on a real network)
const KEYS = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", // deployer / freelancer
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a", // client
];
const art = (n) => JSON.parse(readFileSync(join(root, `contracts/out/${n}.sol/${n}.json`), "utf8"));
const Escrow = art("WorkLatchEscrow"), Reactive = art("WorkLatchReactive"), Mock = art("MockSystem");

const chain = (id, port) => defineChain({ id, name: `local-${id}`, nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [`http://127.0.0.1:${port}`] } } });
const dest = chain(84532, 8545), rnk = chain(5318007, 8546);

function startAnvil(port, chainId) {
  const p = spawn(ANVIL, ["--port", String(port), "--chain-id", String(chainId), "--block-time", "1", "--silent"], { stdio: "inherit" });
  process.on("exit", () => p.kill());
  return p;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  startAnvil(8545, 84532);
  startAnvil(8546, 5318007);
  await sleep(1500);

  const pd = createPublicClient({ chain: dest, transport: http() });
  const pr = createPublicClient({ chain: rnk, transport: http() });
  const deployer = privateKeyToAccount(KEYS[0]);
  const wd = createWalletClient({ chain: dest, transport: http(), account: deployer });
  const wr = createWalletClient({ chain: rnk, transport: http(), account: deployer });

  // mock system contract on "Lasna", mock proxy (just needs debt()) on "Base"
  await pr.request({ method: "anvil_setCode", params: [SYSTEM, Mock.deployedBytecode.object] });
  await pd.request({ method: "anvil_setCode", params: [PROXY, Mock.deployedBytecode.object] });
  for (const [c, a] of [[pr, SYSTEM], [pd, PROXY]]) {
    await c.request({ method: "anvil_impersonateAccount", params: [a] });
    await c.request({ method: "anvil_setBalance", params: [a, "0x56BC75E2D63100000"] });
  }

  const deploy = async (w, p, a, args, value = 0n) => {
    const hash = await w.deployContract({ abi: a.abi, bytecode: a.bytecode.object, args, value });
    return (await p.waitForTransactionReceipt({ hash })).contractAddress;
  };
  const escrow = await deploy(wd, pd, Escrow, [PROXY, 250, deployer.address, 60n, 86400n], parseEther("0.05"));
  const reactive = await deploy(wr, pr, Reactive, [84532n, escrow, CRON10, 30n], parseEther("1"));
  await pd.waitForTransactionReceipt({ hash: await wd.writeContract({ address: escrow, abi: Escrow.abi, functionName: "setReactive", args: [reactive] }) });

  writeFileSync(join(root, "web/public/config.json"), JSON.stringify({ destChainId: 84532, destRpc: "http://127.0.0.1:8545", escrow, lasnaRpc: "http://127.0.0.1:8546", reactive }, null, 2) + "\n");
  console.log(`\nescrow   ${escrow}  (chain 84532 @ :8545)\nreactive ${reactive}  (chain 5318007 @ :8546)`);
  console.log(`freelancer key ${KEYS[0]}\nclient key     ${KEYS[1]}`);
  console.log("web/public/config.json written. In another shell: cd web && npm run dev\n");

  const sysW = createWalletClient({ chain: rnk, transport: http(), account: SYSTEM });
  const proxyW = createWalletClient({ chain: dest, transport: http(), account: PROXY });
  const mockAbi = Mock.abi;
  let from = await pd.getBlockNumber();
  let delivered = 0n;
  let lastTick = 0;

  const react = async (rec) => {
    const hash = await sysW.writeContract({ address: reactive, abi: Reactive.abi, functionName: "react", args: [rec] });
    await pr.waitForTransactionReceipt({ hash });
  };

  for (;;) {
    // 1. origin logs -> react()
    const head = await pd.getBlockNumber();
    if (head >= from) {
      const logs = await pd.getLogs({ address: escrow, fromBlock: from, toBlock: head });
      for (const l of logs) {
        await react({
          chainId: 84532n, contractAddress: escrow,
          topic0: BigInt(l.topics[0]), topic1: BigInt(l.topics[1] ?? 0), topic2: BigInt(l.topics[2] ?? 0), topic3: BigInt(l.topics[3] ?? 0),
          data: l.data, blockNumber: l.blockNumber, opCode: BigInt(l.topics.length), blockHash: BigInt(l.blockHash), txHash: BigInt(l.transactionHash), logIndex: BigInt(l.logIndex),
        });
        console.log(`react() <- ${l.transactionHash.slice(0, 12)} topic ${l.topics[0].slice(0, 10)}`);
      }
      from = head + 1n;
    }
    // 2. Cron10 tick while subscribed
    const now = Date.now();
    if (now - lastTick > 10_000) {
      lastTick = now;
      const on = await pr.readContract({ address: SYSTEM, abi: mockAbi, functionName: "isSubscribed", args: [5318007n, CRON_EMITTER, CRON10] });
      if (on) {
        await react({ chainId: 5318007n, contractAddress: CRON_EMITTER, topic0: CRON10, topic1: 0n, topic2: 0n, topic3: 0n, data: "0x", blockNumber: 0n, opCode: 1n, blockHash: 0n, txHash: BigInt(now), logIndex: 0n });
        console.log("cron tick");
      }
    }
    // 3. callbacks -> destination through the proxy
    const n = await pr.readContract({ address: SYSTEM, abi: mockAbi, functionName: "cbCount" });
    for (; delivered < n; delivered++) {
      const cb = await pr.readContract({ address: SYSTEM, abi: mockAbi, functionName: "cb", args: [delivered] });
      const { functionName, args } = decodeFunctionData({ abi: Escrow.abi, data: cb.payload });
      const data = encodeFunctionData({ abi: Escrow.abi, functionName, args: [cb.requester, ...args.slice(1)] });
      const hash = await proxyW.sendTransaction({ to: cb.recipient, data, gas: cb.gasLimit });
      await pd.waitForTransactionReceipt({ hash });
      console.log(`callback ${functionName}(job ${args[1]}) -> ${hash.slice(0, 12)}`);
    }
    await sleep(1000);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
