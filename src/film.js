// The picture's film curve as plain numbers (no graphics code): what a colour becomes on the screen.
/** three.js's ACES film curve for one colour (linear in, linear out), so a backdrop can be cleared to what the curve would make of it. */
export function acesFilmic([r, g, b], exposure) {
  const k = exposure / 0.6, m = (M, v) => M.map((q) => q[0] * v[0] + q[1] * v[1] + q[2] * v[2]);
  const c = m([[0.59719, 0.35458, 0.04823], [0.076, 0.90834, 0.01566], [0.0284, 0.13383, 0.83777]], [r * k, g * k, b * k]).map((v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081));
  return m([[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]], c).map((v) => Math.min(1, Math.max(0, v)));
}
