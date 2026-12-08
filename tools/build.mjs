// 브라우저에 필요한 파일만 배포한다. 서버 코드·문서·시험·환경 변수는 정적 경로에서 제외한다.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
const root = path.resolve(import.meta.dirname, '..');
const output = path.join(root, 'dist');
// 화면 코드가 더는 부르지 않는 원본 그림. Codex 원본 묶음은 tools/slice-ui-art.py 로 잘라 img/ui-art 에 둔 것만 쓴다.
// 코드(index.html·css·js)에 이름이 다시 나오면 그대로 배포해서, 다른 작업이 이 그림을 쓰기 시작해도 깨지지 않게 한다.
const unusedOriginals = [
  'img/art/redesign-2026-11',
  'img/art/region-atlas.png',
  'img/art/city-field.webp',
  'img/art/title-logo.png',
  'img/ui/audio-on.png',
  'img/ui/audio-off.png',
  'img/ui/music-on.png',
  'img/ui/music-off.png'
];
async function screenCode() {
  const texts = [await fs.readFile(path.join(root, 'index.html'), 'utf8')];
  for (const folder of ['css', 'js']) {
    for (const file of await fs.readdir(path.join(root, folder), { recursive: true })) {
      if (/\.(css|js)$/.test(file)) texts.push(await fs.readFile(path.join(root, folder, file), 'utf8'));
    }
  }
  return texts.join('\n');
}
const code = await screenCode();
const skipped = unusedOriginals.filter(relative => !code.includes(path.basename(relative))).map(relative => path.join(root, relative));
const externalOnly = ['img/model', 'img/pokemon', 'img/thumb', 'img/field', 'sounds/cries', 'img/art/stickers/pikachu-sticker.webp', 'img/art/stamps', 'img/battle/berry-razz.png', 'img/ui-art/title-logo-flat.webp', 'img/ui-art/title-logo.webp'].map(relative => path.join(root, relative));
const keep = source => ![...skipped, ...externalOnly].some(excluded => source === excluded || source.startsWith(excluded + path.sep));
// dist는 이 도구가 만든 재생성 가능한 결과물이다. 이전 배포의 미사용 파일을 남기지 않는다.
await fs.rm(output, { recursive: true, force: true });
await fs.mkdir(output, { recursive: true });
for (const file of ['index.html', 'css', 'js', 'img', 'sounds', 'manifest.webmanifest', 'sw.js', 'privacy.html', 'terms.html']) {
  await fs.cp(path.join(root, file), path.join(output, file), { recursive: true, force: true, filter: keep });
}
const shell = ['index.html', 'manifest.webmanifest', 'privacy.html', 'terms.html'];
for (const folder of ['css', 'js']) for (const file of await fs.readdir(path.join(output, folder), { recursive:true })) if (/\.(css|js)$/.test(file)) shell.push(folder+'/'+file);
// 화면 글씨체(css/fonts)도 처음 설치 때 받아 두어 오프라인·다음 방문에 바로 쓴다.
for (const file of await fs.readdir(path.join(output, 'css', 'fonts'))) if (file.endsWith('.woff2')) shell.push('css/fonts/' + file);
shell.push('img/ui-art/adventure-logo.webp','img/ui-art/app-icon-192.png','img/ui-art/app-icon-512.png');
const newYardArt = /^furniture-|^board-(picnic|treehouse|coral|hotSpring|lantern|observatory)\.png$|^props-(flower|forest|sea|space|cherry)\.png$/;
for (const file of await fs.readdir(path.join(output, 'img', 'yard'))) {
  if (newYardArt.test(file)) shell.push('img/yard/' + file);
}
const hash=createHash('sha256');for(const file of shell)hash.update(await fs.readFile(path.join(output,file)));
const revision=hash.digest('hex').slice(0,12);
const { version } = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
const precacheManifest = [
  `self.APP_REVISION=${JSON.stringify(revision)};`,
  `self.APP_VERSION=${JSON.stringify(version)};`,
  `self.APP_SHELL=${JSON.stringify(shell.map(file => '/' + file))};`,
].join('\n') + '\n';
await fs.writeFile(path.join(output, 'precache-manifest.js'), precacheManifest);
// sw.js 자체 바이트에 리비전을 넣는다(1.10.2). importScripts 한 파일만 바뀌면 업데이트를 못 알아채는 Safari 가 있어
// 옛 서비스워커가 옛 css·js 를 계속 내줬다(새 index.html 과 섞여 빈 하얀 ☰·모든 화면의 설정 버튼, lat.md/sw-update-1.10.2-2026-12-03.md).
const swFile=path.join(output,'sw.js');
const swSource=await fs.readFile(swFile,'utf8');
const swImport="importScripts('/precache-manifest.js');";
if(!swSource.includes(swImport))throw new Error('sw.js 의 importScripts 줄을 찾지 못했습니다.');
await fs.writeFile(swFile,swSource.replace(swImport,"importScripts('/precache-manifest.js?v="+revision+"');"));
console.log(`게임 화면·데이터·그림을 dist에 준비했습니다. 쓰지 않는 원본 ${skipped.length}개는 뺐습니다.`);
