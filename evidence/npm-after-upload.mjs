import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { startRegistry } from "../fixture/registry.mjs";

const registry = await startRegistry({ loseFirstReply: ["@fixture/one"] });
const work = resolve("timeout-files");
const planPath = ".github/intentional/plan.json";
const plan = JSON.parse(readFileSync(planPath));
plan.targets.npm.consumer_path.registry = registry.npm;
plan.targets.npm.consumer_path.packages = ["@fixture/one"];
writeFileSync(planPath, JSON.stringify(plan));
mkdirSync(work);
const npmrc = resolve(work, "npmrc");
writeFileSync(npmrc, registry.npm.replace("http:", "") + "/:_authToken=fixture\n");
const version = JSON.parse(readFileSync("npm/one/package.json")).version;
const packages = ["@fixture/one"];
const files = packages.map((name) => name.slice(1).replace("/", "-") + "-" + version + ".tgz");
const script = ".github/actions/intentional-release/publish/npm.sh";
const env = {
  ...process.env,
  VERSION: version,
  WAIT_SECONDS: "600",
  POLL_SECONDS: "5",
  npm_config_fetch_retries: "0",
  NPM_CONFIG_USERCONFIG: npmrc,
  npm_config_cache: resolve(work, "npm-cache"),
};
const run = (command, args, environment = env) => new Promise((resolveRun, reject) => {
  const child = spawn(command, args, { env: environment, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk) => {
      process.stdout.write(chunk);
      output += chunk;
    });
  }
  child.on("error", reject);
  child.on("close", (status) => resolveRun({ status, output }));
});
try {
  for (const packageDir of ["./npm/one"]) {
    assert.equal((await run("npm", ["pack", packageDir, "--pack-destination", work])).status, 0);
  }
  env.STAGED = JSON.stringify({targets:{npm:{files: files.map((name) => ({
    name, sha256: createHash("sha256").update(readFileSync(resolve(work, name))).digest("hex")
  }))}}});
  const first = await run("bash", [script, "publish", work]);
  assert.equal(first.status, 1);
  assert.match(first.output, /injected lost reply/);
  assert.deepEqual(registry.log, [`npm accepted @fixture/one@${version}`]);
  const second = await run("bash", [script, "publish", work]);
  assert.equal(second.status, 0);
  assert.match(second.output, /already on npm with the staged tarball's integrity/);
  assert.equal((await run("bash", [script, "served"])).status, 0);
  assert.deepEqual(registry.log, [`npm accepted @fixture/one@${version}`]);
  console.log("Verified one accepted upload, an initial publisher failure, no second upload, and matching served bytes.");
} finally {
  await registry.close();
}
