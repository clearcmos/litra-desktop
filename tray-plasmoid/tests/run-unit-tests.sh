#!/usr/bin/env bash
# Unit tests for the widget's .mjs helpers, failing under 95% coverage.
# Needs Node 22.10 or later for the coverage threshold flags.

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."

exec node --test --experimental-test-coverage \
    --test-coverage-include='tray-plasmoid/package/**' \
    --test-coverage-lines=95 --test-coverage-branches=95 --test-coverage-functions=95 \
    tray-plasmoid/tests/*.test.mjs
