// Orthographic miniature. The ground plane is X/Z, positive Y is up.
// Draw the opaque solids back to front. Both visible walls face the camera.
export type Point = [number, number, number];
type Screen = [number, number];
type Paint = string | CanvasGradient;
export function projection(ctx: CanvasRenderingContext2D, yaw: number, elevation: number) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const rise = Math.sin(elevation);
  const up = Math.cos(elevation);
  function at(x: number, y: number, z: number): Screen {
    return [x * c - z * s, (x * s + z * c) * rise - y * up];
  }
  function polygon(points: Point[], fill: Paint, round = 0) {
    const vertices = points.map(pt => at(...pt));
    ctx.beginPath();
    vertices.forEach(([x, y], i) => {
      const [u, v] = vertices[(i + vertices.length - 1) % vertices.length];
      const [a, b] = vertices[(i + 1) % vertices.length];
      const f = Math.min(.44, round / Math.hypot(u - x, v - y));
      const g = Math.min(.44, round / Math.hypot(a - x, b - y));
      ctx.lineTo(x + (u - x) * f, y + (v - y) * f);
      ctx.quadraticCurveTo(x, y, x + (a - x) * g, y + (b - y) * g);
    });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  function line(points: Point[], color: string, width: number) {
    ctx.beginPath();
    for (const point of points) ctx.lineTo(...at(...point));
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function shade(hex: string, k: number) {
    const n = parseInt(hex.slice(1), 16);
    return 'rgb(' + [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.min(255, Math.round(v * k))).join(', ') + ')';
  }
  // X/Z are the centre of the footprint, Y is the bottom.
  function box([x, y, z]: Point, [w, h, d]: Point, color: string) {
    const bevel = Math.min(.06, h * .2);
    const l = x - w / 2, r = x + w / 2, f = z + d / 2, b = z - d / 2, t = y + h;
    const front = ctx.createLinearGradient(...at(l, t, f), ...at(r, y, f));
    front.addColorStop(0, shade(color, .97));
    front.addColorStop(1, shade(color, .78));
    const side = ctx.createLinearGradient(...at(r, t, f), ...at(r, y, b));
    side.addColorStop(0, shade(color, .72));
    side.addColorStop(1, shade(color, .56));
    polygon([[l, y, f], [r, y, f], [r, t, f], [l, t, f]], front, bevel);
    polygon([[r, y, f], [r, y, b], [r, t, b], [r, t, f]], side, bevel);
    polygon([[l, t, b], [r, t, b], [r, t, f], [l, t, f]], shade(color, 1.09), bevel);
    if (bevel && w > .25 && h > .15) line([[l + .06, t, f], [r, t, f], [r, t, b + .06]], '#ffffff60', .018);
  }
  function shadow([x, y, z]: Point, [w, d]: Screen, intensity = .4) {
    ctx.save();
    ctx.translate(...at(x, y, z));
    ctx.transform(w * c, w * s * rise, -d * s, d * c * rise, 0, 0);
    const g = ctx.createRadialGradient(0, 0, .02, 0, 0, .74);
    g.addColorStop(0, 'rgba(1, 33, 42, ' + intensity + ')');
    g.addColorStop(.56, 'rgba(1, 33, 42, ' + intensity * .7 + ')');
    g.addColorStop(1, 'rgba(1, 33, 42, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  // Rotate the projected cylinder axis to horizontal, then shade across its radius.
  function drum(axis: 'x' | 'y' | 'z', [x, y, z]: Point, [length, r, color]: [number, number, string]) {
    const [a, b] = axis === 'x' ? at(1, 0, 0) : axis === 'y' ? at(0, 1, 0) : at(0, 0, 1);
    const ab = Math.hypot(a, b);
    const half = length * ab / 2;
    const rx = r * Math.sqrt(Math.max(0, 1 - ab * ab));
    ctx.save();
    ctx.translate(...at(x, y, z));
    ctx.rotate(Math.atan2(b, a));
    const paint = ctx.createLinearGradient(0, -r, 0, r);
    const stops = axis === 'x' ? [.93, 1.18, .86, .57, .47] : [.49, .71, 1.04, .93, .66];
    stops.forEach((v, i) => paint.addColorStop(i / 4, shade(color, v)));
    ctx.beginPath();
    ctx.ellipse(-half, 0, rx, r, 0, Math.PI / 2, Math.PI * 1.5);
    ctx.ellipse(half, 0, rx, r, 0, -Math.PI / 2, Math.PI / 2);
    ctx.fillStyle = paint;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(half, 0, rx, r, 0, 0, Math.PI * 2);
    ctx.fillStyle = shade(color, axis === 'y' ? 1.1 : .81);
    ctx.fill();
    ctx.restore();
  }
  return { at, box, drum, line, polygon, shadow };
}
export type View = ReturnType<typeof projection>;
