#!/usr/bin/env bash
# build_rules_wasm.sh -- web/rules.wasm, every rule of ECOWAR the RTS, from PARENA/stdlib/ecowar/rts_rules.prn
# (parena build -> LLVM IR -> llc wasm32 -> wasm-ld, the same pipeline MIXFORGE's build_dsp_wasm.sh uses), then
# runs web/rules_test.mjs against it.
set -euo pipefail
cd "$(dirname "$0")/.."
PARENA_ROOT="${PARENA_ROOT:-../PARENA}"
LLC="${LLC:-$(command -v llc || command -v llc-18 || true)}"
WASM_LD="${WASM_LD:-$(command -v wasm-ld || command -v wasm-ld-18 || true)}"
[ -x "$PARENA_ROOT/parena" ] || { echo "build_rules_wasm.sh: $PARENA_ROOT/parena not found -- build PARENA first (make parena)" >&2; exit 1; }
[ -n "$LLC" ] && [ -n "$WASM_LD" ] || { echo "build_rules_wasm.sh: llc/wasm-ld not found" >&2; exit 1; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
"$PARENA_ROOT/parena" build "$PARENA_ROOT/stdlib/ecowar/rts_rules.prn" -o "$tmp/rules.ll"
"$LLC" -O2 -mtriple=wasm32-unknown-unknown -filetype=obj "$tmp/rules.ll" -o "$tmp/rules.o"
"$WASM_LD" --no-entry --export-all --allow-undefined -o web/rules.wasm "$tmp/rules.o"
node web/rules_test.mjs
echo "build_rules_wasm.sh: web/rules.wasm built and verified"
