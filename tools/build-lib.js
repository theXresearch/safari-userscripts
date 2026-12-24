// lib/mediabunny-*-kw.min.js 만들기 (lib/README.md 참고). mediabunny·esbuild가 설치된 폴더를 인자로 줄 수 있음
const path = require('path'), root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const req = n => require(require.resolve(n, { paths: [root] }));
const ver = JSON.parse(require('fs').readFileSync(path.join(root, 'node_modules/mediabunny/package.json'), 'utf8')).version;
req('esbuild').buildSync({
  stdin: { resolveDir: root, contents: `export { Input, BlobSource, MPEG_TS, MP4, QTFF, WEBM, MATROSKA, ADTS, MP3, Output, Mp4OutputFormat, StreamTarget,
    EncodedVideoPacketSource, EncodedAudioPacketSource, EncodedPacketSink } from 'mediabunny';` },
  bundle: true, minify: true, format: 'iife', globalName: 'KwMedia', target: 'safari16', legalComments: 'none', charset: 'ascii',
  banner: { js: `/* Mediabunny ${ver} | Copyright (c) Vanilagy and contributors | MPL-2.0 | https://github.com/Vanilagy/mediabunny */\nvar KwMediaLoad=function(){` },
  footer: { js: 'return KwMedia};' },
  outfile: path.join(__dirname, `../lib/mediabunny-${ver}-kw.min.js`)
});
console.log('만듦: mediabunny', ver);
