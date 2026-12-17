#!/bin/zsh
set -eu
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$(dirname "$0")"
if ! command -v node >/dev/null; then
    echo "Instala Node.js 22 o posterior para abrir CuyMan."
    exit 1
fi
if [[ ! -f node_modules/croner/package.json || ! -f node_modules/quickjs-emscripten/package.json || ! -f node_modules/chai/chai.js || ! -f node_modules/@modelcontextprotocol/sdk/package.json ]]; then
    npm ci --ignore-scripts --no-audit --no-fund
fi
exec node server.js --open
