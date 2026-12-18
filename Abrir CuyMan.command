#!/bin/zsh
set -eu
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$(dirname "$0")"
if ! command -v node >/dev/null; then
    echo "Instala Node.js 22 o posterior para abrir CuyMan."
    exit 1
fi
if [[ ! -f node_modules/chai/index.js ]] || ! node -e '
    const {packages} = require("./package-lock.json")
    for (const name of Object.keys(packages[""].dependencies)) {
        const dir = "node_modules/" + name
        if (require("./" + dir + "/package.json").version !== packages[dir].version) process.exit(1)
    }
' 2>/dev/null; then
    npm ci --ignore-scripts --no-audit --no-fund
fi
exec node server.js --open
