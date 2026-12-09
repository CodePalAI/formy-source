/*
 * The one source for every Fireberry manifest (dev, private, and later the
 * marketplace). Component ids differ per app and live in ids/<target>.json;
 * scripts/manifest.mjs joins the two, so the manifests never drift apart.
 */
export default {
  app: {
    name: { dev: 'formy-fireberry-dev', private: 'Formy', marketplace: 'Formy' },
    description: 'Formy: טפסים חתומים שנשלחים מהכרטיס וחוזרים אליו מלאים',
  },
  components: [
    {
      key: 'side',
      type: 'side-menu',
      title: 'Formy',
      build: 'side',
      settings: { iconName: 'Form', width: 'M' },
    },
    {
      key: 'record-account',
      type: 'record',
      title: 'Formy',
      build: 'record',
      settings: { iconName: 'Form', iconColor: '#039BE5', objectType: 1, height: 'L' },
    },
    {
      key: 'record-opportunity',
      type: 'record',
      title: 'Formy',
      build: 'record',
      settings: { iconName: 'Form', iconColor: '#039BE5', objectType: 4, height: 'L' },
    },
    {
      key: 'global',
      type: 'global-menu',
      title: 'Formy',
      build: 'global',
      settings: { displayName: 'Formy', iconName: 'Form' },
    },
  ],
  /**
   * Which env file each target builds with (Vite mode). `check` is CI's
   * build check: production mode with placeholder URLs (scripts/build.mjs),
   * never packaged (scripts/manifest.mjs refuses it).
   */
  modes: { dev: 'development', private: 'production', marketplace: 'production', check: 'production' },
}
