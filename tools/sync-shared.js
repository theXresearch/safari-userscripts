// tools/shared/*.js 의 공통 코드를 src/*.user.js 의 표시(>>> … <<<) 사이에 그대로 넣음
// (iPhone의 Userscripts 앱에는 파일 하나씩 설치하므로, 공통 코드도 각 파일 안에 들어 있어야 함)
// 실행: node tools/sync-shared.js          → 넣기
//       node tools/sync-shared.js --check  → 넣지 않고 같은지만 확인 (시험에서 사용)
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '../src'), check = process.argv.includes('--check');
let bad = 0;
for (const s of fs.readdirSync(path.join(__dirname, 'shared'))) {
  const name = s.replace('.js', ''), code = fs.readFileSync(path.join(__dirname, 'shared', s), 'utf8');
  const re = new RegExp(`(  // >>> 공통 코드 ${name} [^\\n]*\\n)[\\s\\S]*?(  // <<< 공통 코드 ${name}\\n)`);
  for (const f of fs.readdirSync(src).filter(n => n.endsWith('.user.js'))) {
    const p = path.join(src, f), old = fs.readFileSync(p, 'utf8');
    if (!re.test(old)) continue;
    const now = old.replace(re, (_, a, b) => a + code + b);
    if (now === old) { console.log('같음:', f, '←', s); continue; }
    if (check) { bad++; console.log(`✗ ${f}: 공통 코드가 tools/shared/${s}와 다름 → node tools/sync-shared.js`); } else { fs.writeFileSync(p, now); console.log('넣음:', f, '←', s); }
  }
}
process.exit(bad ? 1 : 0);
