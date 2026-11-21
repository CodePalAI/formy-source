/**
 * Formy PDF feature — statically imported locale bundles.
 *
 * These are `import`ed (not read from disk) on purpose. The production
 * image only ships the Nitro build output (`COPY --from=builder
 * /app/.output/ /app/` in `docker/Dockerfile.client`), so `client/i18n/lang/`
 * does not exist at runtime. Reading the JSON from the filesystem therefore
 * resolved nothing in production and every `editor.preview.pdf.*` key
 * leaked into the generated PDF as a raw key.
 *
 * Importing the bundles makes the bundler inline them into the server
 * output, so the exact same messages resolve in dev, vitest and prod.
 *
 * Every file in `client/i18n/lang/` must have an entry here; the guard in
 * `test/unit/pdf-i18n.test.ts` fails the build if one is missing.
 */

import ar from '../../i18n/lang/ar.json'
import bn from '../../i18n/lang/bn.json'
import ca from '../../i18n/lang/ca.json'
import cs from '../../i18n/lang/cs.json'
import de from '../../i18n/lang/de.json'
import en from '../../i18n/lang/en.json'
import es from '../../i18n/lang/es.json'
import eu from '../../i18n/lang/eu.json'
import fr from '../../i18n/lang/fr.json'
import gl from '../../i18n/lang/gl.json'
import he from '../../i18n/lang/he.json'
import hi from '../../i18n/lang/hi.json'
import hu from '../../i18n/lang/hu.json'
import it from '../../i18n/lang/it.json'
import ja from '../../i18n/lang/ja.json'
import jv from '../../i18n/lang/jv.json'
import ko from '../../i18n/lang/ko.json'
import mr from '../../i18n/lang/mr.json'
import nl from '../../i18n/lang/nl.json'
import pa from '../../i18n/lang/pa.json'
import pl from '../../i18n/lang/pl.json'
import pt from '../../i18n/lang/pt.json'
import ru from '../../i18n/lang/ru.json'
import sk from '../../i18n/lang/sk.json'
import sr from '../../i18n/lang/sr.json'
import sv from '../../i18n/lang/sv.json'
import ta from '../../i18n/lang/ta.json'
import te from '../../i18n/lang/te.json'
import tr from '../../i18n/lang/tr.json'
import uk from '../../i18n/lang/uk.json'
import ur from '../../i18n/lang/ur.json'
import vi from '../../i18n/lang/vi.json'
import zh from '../../i18n/lang/zh.json'

export type LocaleBundle = Record<string, unknown>

export const PDF_LOCALE_BUNDLES: Record<string, LocaleBundle> = {
  ar, bn, ca, cs, de, en, es, eu, fr, gl,
  he, hi, hu, it, ja, jv, ko, mr, nl, pa,
  pl, pt, ru, sk, sr, sv, ta, te, tr, uk,
  ur, vi, zh,
}
