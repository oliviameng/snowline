import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const solverCode = fs.readFileSync(path.join(dir, "snowline-physics.js"), "utf8");

const sandbox = { window: {}, performance, Math, Float32Array, Float64Array, Int32Array, Uint8Array, Uint32Array };
vm.runInNewContext(solverCode, sandbox, { filename: "snowline-physics.js" });

const report = sandbox.window.SnowlinePhysics.verifyPhysics();
const passed = report.checks.filter((c) => c.passed).length;

console.log(`Snowline Physics Verification: ${passed}/${report.checks.length} PASSED`);
console.log(
  `Benchmarks: Winstral Sx ${report.benchmarks.windRuntimeMs.toFixed(1)} ms | Voellmy-Salm ${report.benchmarks.runoutRuntimeMs.toFixed(1)} ms\n`
);

for (const c of report.checks) {
  console.log(`  [${c.passed ? "PASS" : "FAIL"}] ${c.name}`);
}

process.exit(report.passed ? 0 : 1);
