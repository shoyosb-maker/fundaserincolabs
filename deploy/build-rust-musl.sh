#!/usr/bin/env bash
# Compilación reproducible del binario Linux estático de Fundaserinco CRM.
# Requisitos: Rust + cargo-zigbuild + Zig en PATH.
# Uso (Linux/WSL/Git Bash): bash deploy/build-rust-musl.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if ! command -v cargo >/dev/null 2>&1; then
  echo "Falta cargo (Rust). Instálalo antes de compilar." >&2
  exit 1
fi
if ! command -v zig >/dev/null 2>&1; then
  echo "Falta zig (cargo-zigbuild). Agrégalo al PATH antes de compilar." >&2
  exit 1
fi

cargo zigbuild --manifest-path rust-backend/Cargo.toml --target x86_64-unknown-linux-musl --release
BIN="$ROOT/rust-backend/target/x86_64-unknown-linux-musl/release/fundaserinco-rust"
if [ ! -f "$BIN" ]; then
  echo "No se encontró el binario esperado: $BIN" >&2
  exit 2
fi
sha256sum "$BIN"
ls -lh "$BIN"
echo "Binario listo. Subirlo al servidor con respaldo previo y verificar /api/health tras reiniciar."
