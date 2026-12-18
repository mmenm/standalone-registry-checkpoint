import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { startRegistry } from "../fixture/registry.mjs";

const registry = await startRegistry({ delay: 900 });
const work = resolve("timeout-files");
const planPath = ".github/intentional/plan.json";
const plan = JSON.parse(readFileSync(planPath));
plan.targets.npm.consumer_path.registry = registry.npm;
writeFileSync(planPath, JSON.stringify(plan));
mkdirSync(work);
const npmrc = resolve(work, "npmrc");
writeFileSync(npmrc, registry.npm.replace("http:", "") + "/:_authToken=fixture\n");
const version = JSON.parse(readFileSync("npm/one/package.json")).version;
const packages = ["@fixture/one", "@fixture/two"];
const files = packages.map((name) => name.slice(1).replace("/", "-") + "-" + version + ".tgz");
const script = ".github/actions/intentional-release/publish/npm.sh";
const env = {
  ...process.env,
  VERSION: version,
  WAIT_SECONDS: "600",
  POLL_SECONDS: "5",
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
  for (const packageDir of ["./npm/one", "./npm/two"]) {
    assert.equal((await run("npm", ["pack", packageDir, "--pack-destination", work])).status, 0);
  }
  env.STAGED = JSON.stringify({targets:{npm:{files: files.map((name) => ({
    name, sha256: createHash("sha256").update(readFileSync(resolve(work, name))).digest("hex")
  }))}}});
  assert.equal((await run("bash", [script, "publish", work])).status, 0);
  assert.equal(registry.log.filter((line) => line.startsWith("npm accepted")).length, 2);
  const started = Date.now();
  console.log("The fixture accepted both tarballs. Begin the production 600-second wait at five-second intervals.");
  const first = await run("bash", [script, "served"]);
  assert.equal(first.status, 1);
  assert.match(first.output, /within 600 seconds of the first read:.*answered HTTP 404/);
  assert.ok(Date.now() - started >= 595000);
  for (const name of packages) {
    const entry = registry.npmVersion(name, version);
    registry.seedNpm(name, version, entry.tarball, {at: Date.now() / 1000 - 1000});
  }
  assert.equal((await run("bash", [script, "served"])).status, 0);
  assert.equal(registry.log.length, 2);
  console.log("Re-running the wait completed after the fixture made the accepted version visible. Both original uploads remained the only writes.");
} finally {
  await registry.close();
}
