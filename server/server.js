'use strict';

/**
 * Arranque reversible del CRM.
 *
 * En producción usa el binario Linux de Rust cuando está instalado en
 * ../rust-bin/fundaserinco-rust. Si el binario no existe, o si se define
 * FUNDASERINCO_ENGINE=node, ejecuta el servidor Node original de
 * ./server-node.js. Así la reversa es inmediata sin modificar systemd.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const RUST_BIN = process.env.FUNDASERINCO_RUST_BIN || path.join(__dirname, '..', 'rust-bin', 'fundaserinco-rust');
const useRust = process.env.FUNDASERINCO_ENGINE !== 'node' && fs.existsSync(RUST_BIN);

if (!useRust) {
  if (process.env.FUNDASERINCO_ENGINE !== 'node') console.log('Fundaserinco: binario Rust no instalado; usando motor Node.');
  require('./server-node.js');
} else {
  console.log('Fundaserinco: iniciando motor Rust desde ' + RUST_BIN);
  const env = Object.assign({}, process.env, {
    CRM_ROOT: process.env.CRM_ROOT || path.join(__dirname, '..'),
    SERVE_STATIC: process.env.SERVE_STATIC || '1',
    HOST: process.env.HOST || '127.0.0.1',
    PORT: process.env.PORT || '8787'
  });
  const child = spawn(RUST_BIN, [], { env, stdio: 'inherit' });
  let stopping = false;
  const forward = (signal) => {
    stopping = true;
    if (child.exitCode === null && child.signalCode === null) child.kill(signal);
  };
  process.on('SIGTERM', () => forward('SIGTERM'));
  process.on('SIGINT', () => forward('SIGINT'));
  child.on('error', (err) => {
    console.error('Fundaserinco: no se pudo iniciar Rust: ' + err.message);
    process.exit(1);
  });
  child.on('exit', (code, signal) => {
    if (!stopping) console.error('Fundaserinco: Rust terminó inesperadamente (' + (signal || code) + ')');
    process.exit(code === null ? (stopping ? 0 : 1) : code);
  });
}
