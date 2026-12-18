#!/bin/bash
# Cargar desde la raíz del repositorio. Verificar la distribución antes de extraerla.
sparkle_version=2.11.0
sparkle_hash=34940e60a4f8a0b1c3bcbb8a6ecc15a0708b55d0b667e9a3bfc732df354bb89e
sparkle_dir="$PWD/.build/macos/sparkle"
sparkle_archive="Sparkle-$sparkle_version.tar.xz"
mkdir -p "$sparkle_dir"
if [[ ! -f "$sparkle_dir/$sparkle_archive" ]]; then
  curl -fsSL --retry 3 "https://github.com/sparkle-project/Sparkle/releases/download/$sparkle_version/$sparkle_archive" -o "$sparkle_dir/$sparkle_archive.tmp"
  mv "$sparkle_dir/$sparkle_archive.tmp" "$sparkle_dir/$sparkle_archive"
fi
echo "$sparkle_hash  $sparkle_dir/$sparkle_archive" | shasum -a 256 -c -
tar -xf "$sparkle_dir/$sparkle_archive" -C "$sparkle_dir" bin Sparkle.framework LICENSE
