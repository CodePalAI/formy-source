/**
 * Report a diagnostic to Sentry as a *named* error rather than a bare message.
 *
 * ## Why not `captureMessage`
 *
 * With `attachStacktrace` enabled — which is what makes these reports
 * actionable — the SDK synthesises an exception for a message event and leaves
 * its `type` null. Sentry then falls back to the top stack frame's function
 * name for the issue title.
 *
 * In production that produced an issue titled, in full, `callback`. The real
 * text ("Editor save appears stuck…") survived in the event body, but the
 * title is what appears in the issue stream, in alerts and in search, so the
 * report was effectively unreadable and unsearchable at the only moment it
 * mattered.
 *
 * Naming the error puts that name in `type`, and the issue reads
 * `EditorSaveStuck: Editor save appears stuck…` instead.
 *
 * The name is assigned explicitly rather than relying on the class name because
 * minification rewrites class names in the production bundle, which would put
 * the obfuscated name in the issue title and reintroduce the problem in a
 * subtler form.
 */
export class NamedDiagnosticError extends Error {
  /**
   * @param {string} name Stable, human-readable issue type, e.g. `EditorSaveStuck`.
   * @param {string} message Detail shown after the type in the issue title.
   */
  constructor (name, message) {
    super(message)
    this.name = name
  }
}
