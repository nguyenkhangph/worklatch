// Copies the compiled ABIs from contracts/out into web/src/abi.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
for (const name of ["WorkLatchEscrow", "WorkLatchReactive"]) {
  const art = JSON.parse(readFileSync(join(root, `contracts/out/${name}.sol/${name}.json`), "utf8"));
  writeFileSync(join(root, `web/src/abi/${name}.ts`), `export default ${JSON.stringify(art.abi, null, 2)} as const;\n`);
  console.log("wrote", name);
}
