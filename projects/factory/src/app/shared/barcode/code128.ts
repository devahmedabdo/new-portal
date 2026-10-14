/**
 * The Code 128B encoder lives in `@space/core-print` now, shared with the lab
 * dashboard's sample tube labels so there is one encoder to trust. Re-exported
 * here so this app's imports — and its spec, which still pins the checksum and
 * the geometry — stand unchanged.
 */
export { code128Bars, code128Svg, encodeCode128B } from '@space/core-print';
export type { BarcodeBar, Code128Symbol } from '@space/core-print';
