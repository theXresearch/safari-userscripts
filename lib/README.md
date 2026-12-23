# lib — 스크립트가 `@require`로 불러오는 외부 라이브러리

`mediabunny-1.66.8-kw.min.js` : [Mediabunny](https://github.com/Vanilagy/mediabunny) 1.66.8 (MPL-2.0, 원본 수정 없음)에서
web-save가 쓰는 기능만 골라 묶은 것. 소스는 위 저장소의 1.66.8 / npm `mediabunny@1.66.8`.
`KwMediaLoad()`를 부를 때만 실행됨 (모든 페이지에서 미리 실행하지 않도록).

다시 만들기: `npm i mediabunny@1.66.8 esbuild && node tools/build-lib.js` → main에 push → web-save `@require` 주소의 커밋 번호를 그 커밋으로 변경
