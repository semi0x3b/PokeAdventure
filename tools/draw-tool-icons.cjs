// 홈 화면 아이콘과 주사위·칫솔 그림을 코드로 그린다. 원작 그림을 쓰지 않는다.
// 실행: node tools/draw-tool-icons.cjs (playwright 와 chromium 이 있는 환경)
const { chromium } = require('playwright');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const INK = '#4b3a5a';
// 홈 화면 아이콘: 언덕 위 배낭과 떠오르는 별. 안드로이드가 둥글게 잘라도 남게 그림은 가운데 80% 안에 둔다.
const app = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4dabf7"/><stop offset="1" stop-color="#bfe9ff"/></linearGradient></defs>
<rect width="512" height="512" fill="url(#s)"/>
<g fill="#fff" opacity=".9"><circle cx="70" cy="150" r="30"/><circle cx="108" cy="138" r="40"/><circle cx="150" cy="154" r="28"/><circle cx="392" cy="196" r="26"/><circle cx="428" cy="184" r="36"/><circle cx="468" cy="198" r="26"/></g>
<path d="M0 372 Q130 300 270 352 T512 330 V512 H0Z" fill="#8ce99a"/><path d="M0 430 Q150 360 300 412 T512 396 V512 H0Z" fill="#51cf66"/>
<g stroke="${INK}" stroke-width="16" stroke-linejoin="round" stroke-linecap="round">
<path d="M204 168 Q204 112 256 112 Q308 112 308 168" fill="none"/>
<rect x="116" y="284" width="52" height="104" rx="24" fill="#ffd43b"/><rect x="344" y="284" width="52" height="104" rx="24" fill="#ffd43b"/>
<path d="M150 262 Q150 156 256 156 Q362 156 362 262 V388 Q362 420 330 420 H182 Q150 420 150 388Z" fill="#ff6b6b"/>
<path d="M150 276 Q256 326 362 276" fill="none"/>
<rect x="192" y="328" width="128" height="68" rx="20" fill="#ffd43b"/><path d="M192 354 H320" fill="none"/>
<path d="M256 176 l15 30 33 5 -24 23 6 33 -30 -16 -30 16 6 -33 -24 -23 33 -5Z" fill="#fffdf5" stroke-width="12"/></g></svg>`;
const dice = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><g stroke="${INK}" stroke-width="8" stroke-linejoin="round">
<rect x="62" y="16" width="80" height="80" rx="18" fill="#4dabf7" transform="rotate(12 102 56)"/><rect x="16" y="56" width="88" height="88" rx="20" fill="#fff"/></g>
<g fill="#fff" transform="rotate(12 102 56)"><circle cx="84" cy="38" r="7"/><circle cx="120" cy="38" r="7"/><circle cx="120" cy="74" r="7"/></g>
<g fill="#ff6b6b"><circle cx="40" cy="80" r="8.5"/><circle cx="80" cy="80" r="8.5"/><circle cx="60" cy="100" r="8.5"/><circle cx="40" cy="120" r="8.5"/><circle cx="80" cy="120" r="8.5"/></g></svg>`;
const brush = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><g transform="translate(-4 12) rotate(-45 80 80) scale(.9) translate(9 9)" stroke="${INK}" stroke-width="8" stroke-linejoin="round">
<rect x="98" y="44" width="50" height="34" rx="6" fill="#fff"/><path d="M114 46 V72 M131 46 V72" stroke-width="5"/>
<path d="M94 44 q6 -20 20 -12 q8 -14 20 -2 q18 -4 16 14Z" fill="#8ce99a"/>
<rect x="6" y="74" width="148" height="24" rx="12" fill="#ff6b6b"/></g>
<g fill="#fff" stroke="${INK}" stroke-width="6"><circle cx="34" cy="42" r="15"/><circle cx="60" cy="22" r="9"/></g></svg>`;
// 몸 놀이: 두 팔을 번쩍 든 아이와 움직임 줄.
const move = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><g fill="none" stroke-linecap="round" stroke-linejoin="round">
<g stroke="${INK}" stroke-width="30"><path d="M58 88 L30 52 M102 88 L130 52"/><path d="M68 118 L56 144 M92 118 L104 144"/></g>
<g stroke-width="15"><path d="M58 88 L30 52 M102 88 L130 52" stroke="#ffd43b"/><path d="M68 118 L56 144 M92 118 L104 144" stroke="#4dabf7"/></g></g>
<g stroke="${INK}" stroke-width="8" stroke-linejoin="round"><rect x="52" y="74" width="56" height="52" rx="18" fill="#ffd43b"/><circle cx="80" cy="44" r="27" fill="#ffe3c2"/><path d="M53 42 Q56 15 80 15 Q104 15 107 42 Q92 30 80 32 Q66 30 53 42Z" fill="#8a5a3c"/></g>
<g fill="${INK}"><circle cx="71" cy="48" r="4"/><circle cx="89" cy="48" r="4"/></g>
<g fill="none" stroke="#ff6b6b" stroke-width="8" stroke-linecap="round"><path d="M10 72 Q4 56 10 40 M150 72 Q156 56 150 40"/></g></svg>`;
(async () => {
  const browser = await chromium.launch();
  const save = async (svg, size, file) => {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
    await page.screenshot({ path: path.join(root, file), omitBackground: true });
    await page.close();
  };
  await save(app, 512, 'img/ui-art/app-icon-512.png');
  await save(app, 192, 'img/ui-art/app-icon-192.png');
  await save(dice, 160, 'img/art/icons/dice.png');
  await save(brush, 160, 'img/art/icons/brush.png');
  await save(move, 160, 'img/art/icons/move.png');
  await browser.close();
})();
