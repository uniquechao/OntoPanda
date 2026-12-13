// Produce the full site kit in the web Job. Coordinates shared with the master SVG.
const { readFileSync, writeFileSync, mkdirSync } = require('node:fs');
const { Resvg } = require('@resvg/resvg-js');
const { zipSync } = require('fflate');
const fontkit = require('fontkit');

const folder = 'public/assets/brand';
mkdirSync(folder, { recursive: true });
const navy = '#0A2B50';
const source = readFileSync('public/assets/ontopanda.svg', 'utf8');
const art = source.slice(source.indexOf('<g'), source.lastIndexOf('</svg>'));
const position = (x, y, scale, body) =>
  `<g transform="translate(${x} ${y}) scale(${scale})">${body}</g>`;
const outline = `<path fill="none" stroke="#fff" stroke-width="12" stroke-linejoin="round"
  d="M197 295H227Q175 233 218 157A56 56 0 1 1 301 88Q353 67 407 88A56 56 0 1 1 488 157Q531 234 480 296H510A72 72 0 0 1 510 440H406Q382 440 362 423Q339 440 307 440H197A72.5 72.5 0 0 1 197 295Z"/>`;
const mark = (inverse, body = art) => `<g fill="${navy}">${inverse ? outline : ''}${body}</g>`;

// Rounded wordmark, including the same arch and bowl in repeated letters.
const n = '<path d="M0 49V10M0 23C0 2 36 0 36 23V49"/>';
const a = `<path fill="currentColor" stroke="none" fill-rule="evenodd"
  d="M-3 11C-3 3 10 -2 21 -2Q46 -2 46 22V50C46 60 31 61 29 52C16 65 -8 59 -8 41C-8 25 5 19 27 21C27 12 17 11 8 16C2 19 -3 17 -3 11ZM27 32C17 31 10 33 10 39C10 48 28 46 27 32Z"/>`;
const word = `<g fill="none" stroke="currentColor" stroke-width="18.5" stroke-linejoin="round" stroke-linecap="round">
  <ellipse cx="42" cy="40" rx="32" ry="30.5"/>
  ${position(98, 21, 1, n)}
  <path d="M165 16V58Q165 73 181 70M156 29H181" stroke-width="16"/>
  <ellipse cx="221" cy="49.5" rx="20" ry="21"/>
  <path d="M267 70V11H289C313 11 313 47 289 47H267"/>
  ${position(325, 21, 1, a)}
  ${position(386, 21, 1, n)}
  <ellipse cx="465" cy="49.5" rx="19" ry="21"/>
  <path d="M486 10V70"/>
  ${position(510, 21, 1, a)}
</g>`;
const font = fontkit.openSync('/fonts/NotoSansCJK-Medium.ttc').fonts
  .find(face => face.postscriptName === 'NotoSansCJKsc-Medium');
const motto = '多维知识关联与智能连接，知识汇聚。';
const caption = Array.from(motto, (char, i) => {
  const glyph = font.glyphForCodePoint(char.codePointAt(0));
  if (!glyph.id) throw new Error('No glyph for ' + char);
  const s = 32 / font.unitsPerEm;
  return `<path transform="translate(${i * 33.6} 0) scale(${s} ${-s})" d="${glyph.path.toSVG()}"/>`;
}).join('');
function type(inverse, withCaption = false) {
  const ink = inverse ? '#FFFFFF' : navy;
  return `<g fill="${ink}">${word.replaceAll('currentColor', ink)}${withCaption ? position(-2, 125, 1, caption) : ''}</g>`;
}

// Outline the moving head separately so there is no ghost silhouette at rest.
const animated = art.replace('<g id="panda">', `<g id="panda">
  <path fill="#0A2B50" stroke="#fff" stroke-width="10" d="M227 297Q175 233 218 157A56 56 0 1 1 301 88Q353 67 407 88A56 56 0 1 1 488 157Q531 234 480 297L432 334H264Z"/>`)
  .replace('<g id="links">', `<g id="links">
    <path fill="none" stroke="#fff" stroke-width="10" d="M230 295H197A72.5 72.5 0 0 0 197 440H307Q339 440 362 423Q382 440 406 440H510A72 72 0 0 0 510 296H476"/>`);
const files = {
  'loading.svg': Buffer.from(readFileSync('scripts/loading.svg', 'utf8').replace('<!-- mark -->', animated)),
};
function save(name, width, height, body, size = width) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><title>OntoPanda</title>${body}</svg>`;
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  files[name + '.svg'] = Buffer.from(svg);
  files[name + '.png'] = png;
  return png;
}
function horizontal(name, icon, inverse) {
  save(name, 960, 240, position(-52, -4, .5, icon) + position(280, 73, 1.18, type(inverse)), 1920);
}

// Keep the ear rims visible against the deep teal login panel even at phone size.
// Draw solid disks behind the forehead so the outside remains transparent.
const loginArt = art.replace(/<circle (cx="\d+" cy="\d+") r="56"\/>/g,
  '<circle $1 r="70" fill="white"/>$&<circle $1 r="37" fill="#207FE4"/>');
horizontal('horizontal-login', mark(true, loginArt), true);

for (const inverse of [false, true]) {
  const suffix = inverse ? '-dark' : '';
  const icon = mark(inverse);
  const label = `<svg xmlns="http://www.w3.org/2000/svg" width="558" height="82" viewBox="0 0 558 82">${type(inverse)}</svg>`;
  files['wordmark' + suffix + '.svg'] = Buffer.from(label);
  save('symbol' + suffix, 512, 512, position(-120.5, -8.5, 512 / 480, icon), 1024);
  horizontal('horizontal' + suffix, icon, inverse);
  save('signature' + suffix, 640, 600,
    position(-33, -26, 1, icon) + position(41, 435, 1, type(inverse, true)), 1280);
}
// Small tabs need a larger face, thicker lines and fewer details than print.
const tiny = `<g fill="${navy}" stroke="white" stroke-width=".8">
  <circle cx="8" cy="8" r="6"/><circle cx="24" cy="8" r="6"/>
  <ellipse cx="16" cy="17" rx="14" ry="13"/></g>
  <ellipse cx="16" cy="17" rx="11.8" ry="11" fill="white"/>
  <g fill="${navy}"><ellipse cx="11" cy="15" rx="3.1" ry="4" transform="rotate(35 11 15)"/>
  <ellipse cx="21" cy="15" rx="3.1" ry="4" transform="rotate(-35 21 15)"/>
  <circle cx="16" cy="19.5" r="1.8"/><rect x="2" y="22" width="28" height="8" rx="4"/></g>
  <rect x="3.3" y="23.3" width="12" height="5.4" rx="2.7" fill="#207FE4"/>
  <path stroke="#64EAB8" stroke-width="1.6" d="M18 24L26 26L18 28"/><circle cx="25" cy="26" r="2" fill="#64EAB8"/>`;
const favicon = save('favicon', 32, 32, tiny, 64);
const header = Buffer.from([0,0,1,0,1,0,64,64,0,0,1,0,32,0,0,0,0,0,22,0,0,0]);
header.writeUInt32LE(favicon.length, 14);
files['favicon.ico'] = Buffer.concat([header, favicon]);
writeFileSync('public/favicon.ico', files['favicon.ico']);
writeFileSync('public/logo.png', files['symbol.png']);
save('touch', 180, 180, '<rect width="180" height="180" fill="#EEFAFF"/>' + position(-23, 10.5, .32, mark(false)));
const side = `<g fill="none" stroke="white" stroke-width="2" opacity=".24">
  <path d="M-10 40C42 40 63 88 84 145S130 315 226 315H-10M-10 590C42 590 63 542 84 485S130 315 226 315"/>
  <g fill="#64EAB8" stroke="none"><circle cx="84" cy="145" r="8"/><circle cx="84" cy="485" r="8"/><circle cx="226" cy="315" r="15"/></g></g>`;
save('share', 1200, 630, `<defs><linearGradient id="sky" x2="1" y2="1"><stop stop-color="#103C6F"/><stop offset=".51" stop-color="#0C2449"/><stop offset="1" stop-color="#08625C"/></linearGradient></defs>
  <rect width="1200" height="630" fill="url(#sky)"/>${side}<g transform="translate(1200 0) scale(-1 1)">${side}</g>`
  + position(335, 20, .75, mark(true)) + position(253, 393, 1.24, type(true, true)));
for (const [name, bytes] of Object.entries(files)) writeFileSync(folder + '/' + name, bytes);
files['README.txt'] = Buffer.from(`OntoPanda · ${motto}
symbol 独立标志 / horizontal 横版 / signature 竖版含标语 / favicon 浏览器图标
horizontal-login 登录页横版使用白色耳缘与亮蓝耳心。
以上资源为透明底。-dark 版本用于深色背景。请等比缩放。
loading 透明加载动效，支持减少动态效果。
touch 桌面图标与 share 分享封面自带底色。
藏蓝 #0A2B50 · 亮蓝 #207FE4 · 薄荷绿 #64EAB8 · 白 #FFFFFF
`);
writeFileSync(folder + '/ontopanda.zip', zipSync(files, {mtime: new Date(2026, 0, 1)}));
