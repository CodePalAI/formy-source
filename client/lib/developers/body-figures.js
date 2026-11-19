/**
 * @fileoverview The screenshots a developer document shows: the figure blocks
 * of its sections, in reading order (components/pages/developers/DevBlocks.vue
 * renders a block's figure). The page takes the first as its representative
 * image, and the image sitemap (lib/seo/content-image-sitemap.js) lists them
 * all. A figure block carries nothing else (test/unit/content-image-sitemap.test.ts),
 * so DevBlocks never renders it as another kind of block.
 */

export function developerBodyFigures(body) {
  return (body?.sections || [])
    .flatMap((section) => section.blocks || [])
    .filter((block) => block.figure)
    .map((block) => block.figure)
}
