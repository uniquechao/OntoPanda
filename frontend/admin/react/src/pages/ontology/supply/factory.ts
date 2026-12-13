import { projection, type Point, type View } from './projection';

const white = '#eff8ef';
const light = '#b8dbd7';
const mint = '#79f0cb';
const teal = '#20ad9e';
const deep = '#145266';
const ink = '#102f40';
const amber = '#ffb156';

function tree({ line, polygon, shadow }: View, [x, z]: [number, number], h: number) {
  shadow([x + .2, 0, z], [.98, 1]);
  line([[x, 0, z], [x, h * .5, z]], '#825947', .13);
  for (const f of [.62, .82, 1]) {
    const b = h * (f - .46), r = h * (.33 - f * .14);
    const tip: Point = [x, h * f, z];
    polygon([[x - r, b, z], [x, b, z + r], tip], f === 1 ? '#51ce9d' : '#24ab88', .035);
    polygon([[x, b, z + r], [x + r, b, z], tip], f === 1 ? '#1f9e85' : '#10786e', .035);
  }
}

function crate({ box, shadow }: View, [x, z]: [number, number], y = 0) {
  shadow([x, y, z], [.96, 1]);
  box([x, y, z], [.77, .66, .72], '#efac61');
  box([x, y + .65, z], [.15, .02, .72], '#ffdda1');
  box([x, y + .48, z + .365], [.15, .19, .02], '#ffdda1');
  box([x + .16, y + .14, z + .37], [.26, .16, .02], white);
}

function truck({ box, drum, shadow, line }: View, x: number) {
  const z = 2.12;
  shadow([x, .03, z], [5.2, 1.9], .72);
  for (const axle of [-1.52, -1.02, 1.46]) {
    for (const side of [-.62, .62]) {
      drum('z', [x + axle, .32, z + side], [.24, .32, ink]);
      drum('z', [x + axle, .32, z + side + .13], [.035, .18, light]);
      drum('z', [x + axle, .32, z + side + .16], [.035, .088, deep]);
    }
  }
  box([x, .48, z], [4.28, .22, 1.36], ink);
  box([x - .66, .72, z], [3.18, 1.68, 1.52], white);
  box([x - .66, .72, z + .77], [3.18, .14, .03], teal);
  for (let i = 0; i < 4; i++) box([x - 2.11 + i * .15, .94, z + .77], [.036, 1.27, .02], light);
  // Knowledge graph livery
  const dots: Point[] = [[x - 1.21, 1.85, z + .8], [x - .59, 1.28, z + .8], [x + .04, 1.85, z + .8]];
  line(dots, teal, .082);
  for (const [a, b, d] of dots) drum('z', [a, b, d], [.045, .135, teal]);
  box([x + 1.59, .68, z], [1.19, .72, 1.48], teal);
  box([x + 1.51, 1.38, z], [1.05, .62, 1.43], ink);
  box([x + 1.51, 1.97, z], [1.13, .13, 1.49], mint);
  box([x + 1.44, 1.38, z + .72], [.065, .61, .04], teal);
  box([x + 2.18, .72, z], [.06, .42, .84], deep);
  for (const a of [-.54, .54]) box([x + 2.2, .74, z + a], [.08, .18, .21], '#fff6b4');
  box([x + 2.18, .48, z], [.18, .16, 1.54], light);
}

function depot(v: View, t: number) {
  const { box, drum, shadow } = v;
  box([0, 0, 2.15], [11.96, .025, 2.55], '#546f79');
  for (let n = -5; n <= 5; n++) box([n, .03, 3.14], [.56, .012, .07], white);
  for (const x of [-5.45, -4.65, 4.18, 5.2]) tree(v, [x, -2.62], x === 5.2 ? 2.6 : 1.88);
  shadow([-.4, 0, -1.35], [8.9, 4.25]);
  box([-.6, .01, -1.73], [7.44, .39, 3.89], teal);
  box([-.6, .39, -1.73], [7.4, 2.15, 3.84], white);
  box([-.6, 2.53, -1.73], [7.49, .47, 3.92], deep);
  for (let i = 0; i < 11; i++) box([-3.95 + i * .66, 2.57, .25], [.55, .35, .05], '#84d9da');
  for (let i = 0; i < 5; i++) box([3.16, 2.57, -.16 - i * .73], [.055, .35, .62], '#93e7e2');
  box([-.6, 3, -1.73], [7.71, .23, 4.14], teal);
  box([-.6, 3.22, -1.73], [7.5, .055, 3.96], light);
  for (const x of [-2.78, -1.05]) {
    box([x, 3.3, -1.83], [1.46, .085, 2.82], deep);
    for (let i = 0; i < 5; i++) box([x, 3.39, -2.93 + i * .55], [1.36, .02, .46], '#43849a');
  }
  for (const z of [-2.35, -.92]) {
    box([1.88, 3.28, z], [1.58, .41, 1.17], white);
    for (const x of [1.53, 2.23]) {
      drum('y', [x, 3.69, z], [.07, .31, deep]);
      drum('y', [x, 3.736, z], [.035, .14, light]);
    }
  }
  for (const x of [-2.89, -.62, 1.65]) {
    box([x, .06, .24], [1.9, 2.04, .16], deep);
    box([x, .08, .34], [1.62, 1.91, .06], ink);
    for (let i = 0; i < (x < 0 ? 6 : 2); i++) box([x, 1.78 - i * .255, .39], [1.59, .225, .06], light);
    box([x, 2.11, .39], [2.08, .13, .89], white);
    for (const side of [-.97, .97]) {
      drum('y', [x + side, .34, .58], [.65, .078, amber]);
      drum('y', [x + side, .45, .58], [.16, .082, ink]);
    }
  }
  tree(v, [-5.32, -.53], 2.5);
  tree(v, [4.9, -1.05], 1.75);
  for (const x of [3.78, 4.65]) crate(v, [x, .1]);
  crate(v, [3.78, .1], .68);
  truck(v, -.62 + t * 1.8);
}

function motor({ drum, box, shadow }: View, y: number, z: number) {
  shadow([0, y - 1.4, z], [6, 2.6]);
  for (const x of [-1.6, 1.32]) box([x, y - 1.4, z], [.6, .54, 2.39], deep);
  drum('x', [-2.25, y, z], [.63, 1.13, deep]);
  drum('x', [-1.96, y, z], [.32, 1.28, light]);
  drum('x', [-.22, y, z], [3.24, 1.19, teal]);
  for (let n = 0; n < 12; n++) drum('x', [-1.72 + n * .264, y, z], [.115, 1.32, '#54d9c9']);
  drum('x', [1.47, y, z], [.25, 1.29, deep]);
  drum('x', [1.75, y, z], [.36, 1.25, white]);
  drum('x', [1.96, y, z], [.16, .9, light]);
  drum('x', [2.07, y, z], [.16, .72, deep]);
  drum('x', [2.17, y, z], [.16, .58, amber]);
  drum('x', [2.77, y, z], [1.2, .31, white]);
  drum('x', [3.39, y, z], [.08, .16, deep]);
  for (let n = 0; n < 8; n++) {
    const angle = Math.PI * n / 4;
    drum('x', [1.97, y + Math.sin(angle) * 1.07, z + Math.cos(angle) * 1.07], [.08, .078, deep]);
  }
}

function testBench(v: View, t: number) {
  const { box, drum, line, shadow } = v;
  for (let i = 0; i < 3; i++) {
    const x = -4.65 + i * 1.28;
    box([x, 0, -3.2], [1.18, 3.85, 1.08], white);
    box([x, .18, -2.64], [1.01, 3.47, .09], deep);
    for (let j = 0; j < 8; j++) {
      box([x, .3 + j * .41, -2.57], [.91, .29, .08], '#48798a');
      box([x + .28, .39 + j * .41, -2.52], [.15, .08, .04], j % 3 ? mint : amber);
    }
  }
  shadow([2, 0, -2], [5, 2]);
  box([2, 0, -2.77], [4.89, 3.98, .32], white);
  box([2, .18, -2.58], [4.55, 3.67, .15], ink);
  for (let i = 0; i < 7; i++) box([2, 1 + i * .39, -2.48], [4.22, .015, .02], deep);
  const wave: Point[] = Array.from({ length: 96 }, (_, n) => [n * .043, 2.62 + .58 * Math.sin(n * .23 + t * 4), -2.45]);
  line(wave, mint, .068);
  shadow([0, 0, .53], [8.9, 4]);
  box([0, 0, .42], [7.72, .95, 3.51], deep);
  box([0, .92, .42], [7.99, .26, 3.67], white);
  for (const x of [-2.83, 0, 2.83]) box([x, .35, 2.19], [1.63, .17, .04], teal);
  motor(v, 2.58, .47);
  for (const x of [-4.98, 4.98]) {
    box([x, 0, .62], [.87, 1.1, 2], light);
    drum('y', [x, 1.34, .13], [.56, .18, deep]);
    drum('y', [x, 1.82, .13], [.44, .15, amber]);
  }
}

function assembly(v: View, t: number) {
  const { line, drum, shadow, box } = v;
  for (let i = 0; i < 9; i++) {
    box([i - 4, 0, -3], [.9, 3.5, .43], light);
    box([i - 4, .3, -2.78], [.82, 2.9, .09], deep);
    box([i - 4, 2.95, -2.72], [.75, .14, .06], mint);
  }
  box([0, 3.52, -3], [9.6, .21, .74], white);
  for (const side of [-1, 1]) {
    const x = side * 3.67;
    shadow([x, 0, -.78], [2.47, 2]);
    drum('y', [x, .46, -.78], [.92, 1, deep]);
    drum('y', [x, 1, -.78], [.28, .95, light]);
    const elbow: Point = [x + side * .52, 3.9, -.62];
    const wrist: Point = [x - side * 2, 3.15 + Math.sin(t * Math.PI) * .46, .69];
    const joints: Point[] = [[x, 1.4, -.78], elbow, wrist];
    line(joints, '#a65b2e', .72);
    line(joints, amber, .6);
    for (const [a, b, d] of joints) {
      drum('z', [a, b, d], [.82, .48, amber]);
      drum('z', [a, b, d + .45], [.14, .35, deep]);
      drum('z', [a, b, d + .55], [.1, .19, light]);
    }
    const [a, b, d] = wrist;
    drum('y', [a, b - .58, d], [.75, .18, white]);
    for (const sign of [-1, 1]) line([[a, b - .9, d], [a + sign * .28, b - 1.04, d], [a + sign * .28, b - 1.38, d]], ink, .09);
  }
  shadow([0, 0, 1.8], [11, 3]);
  box([0, 0, 1.92], [10.72, .78, 2.29], teal);
  box([0, .65, 1.92], [10.93, .27, 2.42], deep);
  for (let i = 0; i < 28; i++) drum('z', [-5.22 + i * .385, .97, 1.92], [2.26, .174, light]);
  for (const x of [-3.48, 0, 3.48]) {
    box([x, 1.14, 1.93], [2.7, .09, 1.33], ink);
    line([[x + .13, 2.48, 1.93], [x - .23, 1.4, 1.93]], deep, .41);
    drum('x', [x - .86, 2.71, 1.93], [.61, .31, teal]);
    drum('x', [x + .1, 2.71, 1.93], [1.46, .53, white]);
    drum('x', [x + .89, 2.71, 1.93], [.18, .53, teal]);
    drum('x', [x + .99, 2.71, 1.93], [.05, .4, ink]);
    drum('x', [x + 1.03, 2.71, 1.93], [.04, .17, mint]);
  }
}

export function paint(ctx: CanvasRenderingContext2D, progress: number) {
  const { width, height } = ctx.canvas;
  const step = Math.floor(progress);
  const t = progress - step;
  const lift = Math.sin(t * Math.PI);
  const yaw = .58 + .18 * Math.sin(progress * Math.PI);
  const elevation = .49 + lift * .27;
  const scale = Math.min(width / 15.4, height / 11.2) * (1 - lift * .26);
  const view = projection(ctx, yaw, elevation);
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.translate(width / 2, height * .593);
  ctx.scale(scale, scale);
  const distance = 17;
  const travel = progress * distance;
  const route: Point[] = [0, 1, 2].map(i => [(i * distance - travel) * .84, -.68, -(i * distance - travel) * .54]);
  ctx.setLineDash([.16, .18]);
  view.line(route, '#8dffdf91', .048);
  ctx.setLineDash([]);
  [depot, testBench, assembly].forEach((scene, i) => {
    const [x, , z] = route[i];
    const [u, v] = view.at(x, 0, z);
    if (Math.abs(u) > width / (2 * scale) + 8) return;
    ctx.save();
    ctx.translate(u, v);
    // Fade neighbouring stations at the edge of an exceptionally wide viewport.
    ctx.globalAlpha = Math.min(1, (1 - Math.min(1, Math.abs(i - progress))) * 4);
    view.shadow([0, -1.3, .4], [14.8, 10], .62);
    view.box([0, -.87, 0], [11.8, .45, 7.8], '#12686e');
    view.box([0, -.47, 0], [11.93, .13, 7.93], mint);
    view.box([0, -.35, 0], [12, .35, 8], '#b1d5d2');
    scene(view, Math.max(0, Math.min(1, progress - i)));
    ctx.restore();
  });
  ctx.restore();
}
