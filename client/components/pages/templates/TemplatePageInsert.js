import { Comment, defineComponent } from 'vue'

// Wraps one block of the shared /templates/{slug} page so a template's own
// data file can add content before or after it (#before, #after) without the
// page growing a placeholder. A page with nothing to add renders its block
// exactly as before: the single default-slot node is returned as is, with no
// fragment and no empty v-if comment, so its HTML stays byte-identical
// (test/nuxt/template-page-extras.spec.ts).
export default defineComponent({
  name: 'TemplatePageInsert',
  setup(_props, { slots }) {
    return () => {
      const content = slots.default?.() ?? []
      if (!slots.before && !slots.after) {
        const nodes = content.filter((node) => node.type !== Comment)
        return nodes.length === 1 ? nodes[0] : content
      }
      return [...(slots.before?.() ?? []), ...content, ...(slots.after?.() ?? [])]
    }
  },
})
