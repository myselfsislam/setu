#!/usr/bin/env node
// Puts the text reader for bills (Tesseract, Apache-2.0) in dist/reader7/, so it comes from this site and pictures stay on
// the device. Downloaded only when someone first adds a bill. Change the folder's number here, in src/lib/ocr.ts and in
// sw.js when the version changes: the files are kept on the device for good.
import { cpSync, mkdirSync } from 'node:fs';

const to = 'dist/reader7', from = 'node_modules/';
mkdirSync(to, { recursive: true });
for (const [f, name] of [
  ['tesseract.js/dist/tesseract.esm.min.js'], ['tesseract.js/dist/worker.min.js'], ['tesseract.js/dist/worker.min.js.LICENSE.txt'], ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'], ['tesseract.js-core/LICENSE', 'LICENSE.txt'],
]) cpSync(from + f, `${to}/${name ?? f.split('/').pop()}`);
