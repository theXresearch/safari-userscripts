// rules/youtube.json 만들기: tools/shared/yt-rules.js의 기본값과 같은 내용 (--check = 같은지만 확인)
// YouTube가 이름을 바꿨을 때: yt-rules.js를 고치고 v를 1 올린 뒤 이 명령 → json을 올리면 폰이 하루 안에 받아 씀 (재설치 필요 없음)
const fs = require('fs'), path = require('path'), out = path.join(__dirname, '../rules/youtube.json');
const base = /const base = (\{[\s\S]*?\n {4}\});/.exec(fs.readFileSync(path.join(__dirname, 'shared/yt-rules.js'), 'utf8'))[1];
const text = JSON.stringify(Function('return ' + base)(), null, 2) + '\n';
if (process.argv.includes('--check')) { const same = fs.existsSync(out) && fs.readFileSync(out, 'utf8') === text; console.log(same ? '같음: rules/youtube.json' : '✗ rules/youtube.json이 yt-rules.js와 다름 → node tools/make-rules.js'); process.exit(same ? 0 : 1); }
fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, text); console.log('만듦: rules/youtube.json');
