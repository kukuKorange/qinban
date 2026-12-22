#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p .test
swiftc -parse-as-library mac/Bridge.swift mac/Coach.swift tests/MockCoach.swift tests/BridgeFixture.swift -o .test/bridge
if [ "${1:-}" = "--coach" ]; then
  exec node tests/coach.mjs
fi
if [ "${1:-}" = "--pairing" ]; then
  exec node tests/pairing.mjs
fi
node tests/bridge.mjs "$@"
