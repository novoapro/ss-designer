import { GOBOS, type Gobo } from '../../../../packages/model/src/body.ts'

/** Light goes through these shapes, drawn in a square of 100. The same ones make the small pictures and what the 3D view projects. */
const at = (r: number, a: number, cx = 50, cy = 50) => `${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`
export const disc = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`
const around = (n: number, f: (a: number, i: number) => string, from = -Math.PI / 2) => Array.from({ length: n }, (_, i) => f(from + (i * 2 * Math.PI) / n, i)).join('')
const star = (points: number, out: number, inner: number, cx = 50, cy = 50) => `M${Array.from({ length: points * 2 }, (_, i) => at(i % 2 ? inner : out, -Math.PI / 2 + (i * Math.PI) / points, cx, cy)).join('L')}z`
export const GOBO_PATHS: Record<Gobo, string> = {
  open: disc(50, 50, 48),
  dots: disc(50, 50, 7) + around(6, (a) => { const [x, y] = at(20, a).split(' ').map(Number); return disc(x!, y!, 6) }) + around(12, (a) => { const [x, y] = at(39, a).split(' ').map(Number); return disc(x!, y!, 5.5) }),
  star: star(5, 47, 19),
  cross: 'M42 4h16v38h38v16H58v38H42V58H4V42h38z',
  flower: disc(50, 50, 8) + around(6, (a) => `M${at(12, a)}Q${at(34, a - 0.55)} ${at(47, a)}Q${at(34, a + 0.55)} ${at(12, a)}z`),
  swirl: around(5, (a) => `M${at(6, a)}Q${at(30, a + 0.1)} ${at(47, a + 1.15)}L${at(47, a + 1.75)}Q${at(24, a + 0.9)} ${at(6, a + 0.7)}z`),
  rings: `${disc(50, 50, 47)}${disc(50, 50, 38)}${disc(50, 50, 28)}${disc(50, 50, 18)}${disc(50, 50, 9)}`,
  triangle: `M50 5L91 74H9zM50 34L66 62H34z`,
  bars: [8, 26, 44, 62, 80].map((x) => `M${x} ${x === 8 || x === 80 ? 25 : 8}h11v${x === 8 || x === 80 ? 50 : 84}h-11z`).join(''),
  breakup: around(9, (a, i) => star(4 + (i % 3), 9 + (i % 4) * 1.6, 4, ...(at(i % 2 ? 36 : 19, a * 1.0 + i * 0.13).split(' ').map(Number) as [number, number]))) + star(5, 8, 4),
  window: 'M12 24h34v24H12zM54 24h34v24H54zM12 54h34v24H12zM54 54h34v24H54z',
  burst: around(12, (a) => `M${at(9, a - 0.12)}L${at(47, a - 0.1)}L${at(47, a + 0.1)}L${at(9, a + 0.12)}z`),
}
export const GOBO_NAMES: Record<Gobo, string> = { open: 'Open', dots: 'Dots', star: 'Star', cross: 'Cross', flower: 'Flower', swirl: 'Swirl', rings: 'Rings', triangle: 'Triangle', bars: 'Bars', breakup: 'Breakup', window: 'Window', burst: 'Burst' }

/** All of them side by side in one picture, four by four, for the graphics card. A soft edge, as no lamp is perfectly in focus. */
export function goboSheet(cell = 128): HTMLCanvasElement {
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d')!
  canvas.width = canvas.height = cell * 4
  c.fillStyle = '#000'; c.fillRect(0, 0, cell * 4, cell * 4)
  c.fillStyle = '#fff'; c.filter = 'blur(1.2px)'
  GOBOS.forEach((g, i) => { c.setTransform(cell / 100, 0, 0, cell / 100, (i % 4) * cell, Math.floor(i / 4) * cell); c.fill(new Path2D(GOBO_PATHS[g]), 'evenodd') })
  return canvas
}
