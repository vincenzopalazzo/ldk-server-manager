#!/bin/sh
# QA for the assistant. An agent runs this instead of clicking through the drawer.
#
#   ./scripts/qa.sh
#
# It runs the automated checks for the two things a browser pass used to cover:
# assistant replies render as markdown, and a pasted sign-in address is only
# accepted when it is the loopback callback. Exit 0 means those checks passed.
# A browser is not required. If this fails, stop and read the vitest output.
set -eu
cd "$(dirname "$0")/.."

echo "QA: assistant markdown and sign-in callback"
pnpm --filter web exec vitest --run --project server \
	src/lib/assistant/markdown.test.ts \
	src/lib/assistant/gatewayProviders.test.ts

echo "QA passed"
