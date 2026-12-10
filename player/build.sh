#!/bin/sh
# Build both release components. Personal signing happens on the installer's computer.
set -eu
cd "$(dirname "$0")"
stage=$(mktemp -d)
stage=$(cd "$stage" && pwd -P)
trap 'rm -rf "$stage"' EXIT
git -C "$stage" init -q
git -C "$stage" fetch -q --depth=1 https://github.com/cash94/MonoServer.git a010c4b009ad6bfe9f7e0a03273beb71a5751696
git -C "$stage" checkout -q --detach FETCH_HEAD
git -C "$stage" apply "$PWD/engine.patch"
node build-phone.mjs "$stage/service/PhonePage.g.cs"
cp Pairing.cs MediaTitle.cs "$stage/service/"
cp launcher.png "$stage/service/shared/res/icon.png"
dotnet build "$stage/service/TorrStreamTorrServer.csproj" -c Release "-p:PathMap=$stage=/src/MonoServer"
npm ci --no-audit --no-fund
npm run build
set -- "$stage"/service/bin/Release/tizen40/*.tpk
python3 ../tools/make-release.py "$1"
