#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p .test
swiftc -parse-as-library mac/Bridge.swift tests/BridgeFixture.swift -o .test/bridge
if [ "${1:-}" = "--pairing" ]; then
  exec node tests/pairing.mjs
fi
node tests/bridge.mjs "$@"
