import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { startRegistry } from "./registry.mjs";

const [kind, state] = process.argv.slice(2);
const mode = readFileSync("fixture/mode", "utf8").trim();
const version = JSON.parse(readFileSync("npm/one/package.json", "utf8")).version;
const publish = kind.endsWith("-publish");
const npm = kind.startsWith("npm");
const options = npm
  ? { delay: mode === "timeout" && process.env.GITHUB_RUN_ATTEMPT === "1" ? 900 : 0 }
  : { delay: 12, cargoDelay: 0 };
const registry = await startRegistry({ ...options, port: 15473 });
const npmPackages = ["@fixture/one", "@fixture/two"];
const crates = ["fixture-core", "fixture-cli"];
if (mode === "mismatch" && kind === "npm-publish") {
  registry.seedNpm("@fixture/one", version, Buffer.from("other fixture bytes"));
}


if (state && existsSync(state)) {
  for (const { name, bytes, at } of JSON.parse(readFileSync(state, "utf8"))) {
    const archive = Buffer.from(bytes, "base64");
    if (npm) registry.seedNpm(name, version, archive, { at });
    else registry.seedCrate(name, version, archive, { at });
  }
}
let logged = 0;
const snapshot = () => {
  for (; logged < registry.log.length; logged++) console.log(registry.log[logged]);
  if (!publish) return;
  const packages = npm ? npmPackages : crates;
  const accepted = packages.flatMap((name) => {
    const entry = npm ? registry.npmVersion(name, version) : registry.crateVersion(name, version);
    return entry ? [{ name, bytes: (entry.tarball ?? entry.crate).toString("base64"), at: entry.at }] : [];
  });
  writeFileSync(state + ".tmp", JSON.stringify(accepted));
  renameSync(state + ".tmp", state);
};
const timer = setInterval(snapshot, 200);
process.on("SIGTERM", async () => {
  clearInterval(timer);
  snapshot();
  await registry.close();
});
