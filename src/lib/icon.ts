// One drawing, two renderers: PNG for the dock, SVG for the landing page. Units are on a 256 grid.
const TILE = { x: 16, y: 16, w: 224, h: 224, r: 52, from: "#d9774f", to: "#b5532f" };
const LAYERS: [number, number][] = [[148, 0.45], [114, 0.7], [80, 1]];
const BAR = { x: 60, w: 136, h: 40, r: 12 };

export function drawIcon(size: number): string {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const u = size / 256;
  const round = (x: number, y: number, w: number, h: number, r: number) => {
    g.beginPath();
    g.roundRect(x * u, y * u, w * u, h * u, r * u);
  };
  round(TILE.x, TILE.y, TILE.w, TILE.h, TILE.r);
  const bg = g.createLinearGradient(0, 0, 0, size);
  bg.addColorStop(0, TILE.from);
  bg.addColorStop(1, TILE.to);
  g.fillStyle = bg;
  g.fill();
  for (const [y, a] of LAYERS) {
    round(BAR.x, y, BAR.w, BAR.h, BAR.r);
    g.fillStyle = `rgb(255 255 255 / ${a})`;
    g.fill();
  }
  return c.toDataURL("image/png");
}

export const iconSvg = (): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">` +
  `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="256" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${TILE.from}"/><stop offset="1" stop-color="${TILE.to}"/></linearGradient></defs>` +
  `<rect x="${TILE.x}" y="${TILE.y}" width="${TILE.w}" height="${TILE.h}" rx="${TILE.r}" fill="url(#g)"/>` +
  LAYERS.map(([y, a]) => `<rect x="${BAR.x}" y="${y}" width="${BAR.w}" height="${BAR.h}" rx="${BAR.r}" fill="#fff" fill-opacity="${a}"/>`).join("") +
  `</svg>`;
