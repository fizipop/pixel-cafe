// The home-screen app icons, drawn as little pixel art (one rect per art pixel), so they stay crisp at any size.
type Px = [number, number, number, number, string]; // x, y, w, h, colour
const Icon = ({ rects, bg, label }: { rects: Px[]; bg: string; label: string }) => (
  <span className="grid h-14 w-14 place-items-center border-2 border-[#05030c] shadow-[3px_3px_0_#05030c]" style={{ background: bg }} aria-hidden data-icon={label}>
    <svg width="40" height="40" viewBox="0 0 16 16" shapeRendering="crispEdges">{rects.map(([x, y, w, h, c], i) => <rect key={i} x={x} y={y} width={w} height={h} fill={c} />)}</svg>
  </span>
);

const B = "#4285f4", R = "#ea4335", Y = "#fbbc05", G = "#34a853";
/** A pixel "G" in the four classic colours on white. */
export const GoogleIcon = () => <Icon label="google" bg="#ffffff" rects={[
  [5, 2, 6, 1, R], [3, 3, 2, 1, R], [11, 3, 2, 1, Y], [3, 4, 2, 2, R], [2, 6, 2, 3, Y], [3, 9, 2, 2, G], [4, 11, 2, 1, G], [5, 12, 6, 1, G], [10, 11, 2, 1, G],
  [11, 8, 2, 3, B], [8, 8, 5, 1, B], [8, 7, 1, 1, B],
]} />;
/** A green candlestick chart with a rising arrow on a dark ticker board. */
export const StonksIcon = () => <Icon label="stonks" bg="#0b1220" rects={[
  [2, 11, 2, 3, "#58e18a"], [5, 8, 2, 6, "#58e18a"], [8, 9, 2, 4, "#ff6a7a"], [11, 5, 2, 9, "#58e18a"], [3, 9, 1, 1, "#58e18a"], [6, 6, 1, 1, "#58e18a"], [9, 7, 1, 1, "#ff6a7a"], [12, 3, 1, 1, "#58e18a"],
  [2, 6, 1, 1, "#f2c36b"], [3, 5, 1, 1, "#f2c36b"], [4, 4, 1, 1, "#f2c36b"], [5, 3, 1, 1, "#f2c36b"], [6, 2, 5, 1, "#f2c36b"], [10, 2, 1, 3, "#f2c36b"],
]} />;
/** A tall building with lit windows and an elevator door. */
export const FloorMapIcon = () => <Icon label="floors" bg="#1c3342" rects={[
  [3, 2, 10, 12, "#8aa0b8"], [3, 2, 10, 1, "#b8cade"], [4, 3, 2, 2, "#f2c36b"], [7, 3, 2, 2, "#f2c36b"], [10, 3, 2, 2, "#58e1ff"],
  [4, 6, 2, 2, "#58e1ff"], [7, 6, 2, 2, "#f2c36b"], [10, 6, 2, 2, "#f2c36b"], [4, 9, 2, 2, "#f2c36b"], [10, 9, 2, 2, "#58e1ff"],
  [7, 10, 2, 4, "#3a2d4d"], [7, 12, 1, 1, "#f2c36b"], [2, 14, 12, 1, "#05030c"], [7, 0, 2, 2, "#d9304a"],
]} />;
/** A neon vault door on a dark violet board. */
export const PixelGamesIcon = () => <Icon label="pixelgames" bg="#1a0f3a" rects={[
  [2, 2, 12, 12, "#3a2d6a"], [3, 3, 10, 10, "#120a2a"], [4, 4, 8, 8, "#58e1ff"], [5, 5, 6, 6, "#120a2a"], [7, 4, 2, 8, "#c07aff"], [4, 7, 8, 2, "#c07aff"], [7, 7, 2, 2, "#ffd23f"],
  [1, 7, 1, 2, "#ff5a8a"], [14, 7, 1, 2, "#ff5a8a"],
]} />;
