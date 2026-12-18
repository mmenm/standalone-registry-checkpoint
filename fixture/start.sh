# Source from the release checkout. The only credential is a fixture string.
kind="${1:?fixture registry kind}"
state="${2:-}"
export FIXTURE_NPM=http://127.0.0.1:15473/npm
export FIXTURE_CRATES=http://127.0.0.1:15473/crates/index
export CARGO_REGISTRIES_FIXTURE_INDEX="sparse+$FIXTURE_CRATES/"
export CARGO_REGISTRIES_FIXTURE_TOKEN=fixture
export NPM_CONFIG_USERCONFIG="$RUNNER_TEMP/fixture-npmrc"
printf '//127.0.0.1:15473/npm/:_authToken=fixture\n' > "$NPM_CONFIG_USERCONFIG"
test "$(jq -er '.targets.npm.consumer_path.registry' .github/intentional/plan.json)" = "$FIXTURE_NPM"
test "$(jq -er '.targets["crates-io"].consumer_path.registry' .github/intentional/plan.json)" = "$FIXTURE_CRATES"
node fixture/serve.mjs "$kind" "$state" &
fixture_pid=$!
trap 'kill "$fixture_pid" 2>/dev/null || true; wait "$fixture_pid" 2>/dev/null || true' EXIT
for attempt in {1..50}; do
  if curl --silent --fail "$FIXTURE_CRATES/config.json" >/dev/null; then
    break
  fi
  kill -0 "$fixture_pid"
  sleep .1
done
curl --silent --fail "$FIXTURE_CRATES/config.json" >/dev/null
