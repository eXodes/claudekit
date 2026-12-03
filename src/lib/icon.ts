export function drawIcon(size: number): string {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const u = size / 256;
  const round = (x: number, y: number, w: number, h: number, r: number) => {
    g.beginPath();
    g.roundRect(x * u, y * u, w * u, h * u, r * u);
  };
  round(16, 16, 224, 224, 52);
  const bg = g.createLinearGradient(0, 0, 0, size);
  bg.addColorStop(0, "#d9774f");
  bg.addColorStop(1, "#b5532f");
  g.fillStyle = bg;
  g.fill();
  const layers: [number, number][] = [[148, 0.45], [114, 0.7], [80, 1]];
  for (const [y, a] of layers) {
    round(60, y, 136, 40, 12);
    g.fillStyle = `rgb(255 255 255 / ${a})`;
    g.fill();
  }
  return c.toDataURL("image/png");
}
