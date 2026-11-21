/**
 * @fileoverview The IPTC metadata written into Formy's own page images
 * (lib/seo/page-images.js): who made the image and how.
 *
 * Google reads the creator, the credit line, the copyright notice and the
 * digital source type from an image file
 * (https://developers.google.com/search/docs/appearance/structured-data/image-license-metadata#iptc-photo-metadata).
 * These images are captures of the running product, cards made from them, and
 * drawn diagrams, so none says it was generated; AI-made media say so through
 * lib/seo/ai-media.js instead.
 *
 * Plain ESM, so the render scripts can read it.
 */
import { PAGE_IMAGE_CREDIT, PAGE_IMAGE_SOURCE_TYPES } from './page-images.js'

const escapeXml = value => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

/**
 * One XMP packet with the image's creator (dc:creator), credit line
 * (photoshop:Credit), copyright notice (dc:rights) and IPTC digital source
 * type. The begin attribute holds a byte order mark, as XMP requires.
 */
export function pageImageXmp(sourceType) {
  const source = PAGE_IMAGE_SOURCE_TYPES[sourceType]
  if (!source) throw new Error(`unknown page image source type "${sourceType}"`)
  return [
    '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
    + '<rdf:Description rdf:about=""'
    + ' xmlns:dc="http://purl.org/dc/elements/1.1/"'
    + ' xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/"'
    + ' xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"'
    + ` photoshop:Credit="${escapeXml(PAGE_IMAGE_CREDIT.creditText)}"`
    + ` Iptc4xmpExt:DigitalSourceType="${source.iptc}">`
    + `<dc:creator><rdf:Seq><rdf:li>${escapeXml(PAGE_IMAGE_CREDIT.creator)}</rdf:li></rdf:Seq></dc:creator>`
    + `<dc:rights><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(PAGE_IMAGE_CREDIT.copyrightNotice)}</rdf:li></rdf:Alt></dc:rights>`
    + '</rdf:Description></rdf:RDF></x:xmpmeta>',
    '<?xpacket end="r"?>',
    '',
  ].join('\n')
}
