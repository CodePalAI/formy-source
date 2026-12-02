import { renderSVG } from 'uqr'

/** A QR code as SVG markup, drawn locally: the link never goes to a third party. */
export function qrSvg(text: string): string {
  return renderSVG(text, { ecc: 'M', border: 1, pixelSize: 6, whiteColor: '#ffffff', blackColor: '#16181D' })
}
