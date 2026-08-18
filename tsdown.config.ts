/**
 * Client-bundle build for @zoytown/dsh-billing.
 *
 * The harness builds its in-tree UI plugins with a shared preset
 * (`packages/client/tsdown.client.ts`) that is **not published**, so an
 * out-of-tree plugin has to restate the artifact contract itself. The contract
 * the browser loader enforces:
 *
 * - **CJS closure factory.** The bundle does not export; it calls
 *   `window.__ModuleLoader__.load({id, factory})`. Executing the script only
 *   REGISTERS the factory — every side effect, CSS injection included, runs
 *   later at materialization.
 * - **Frozen module table.** Only the platform seed specifiers may stay
 *   external; the loader can answer nothing else. Everything else must inline,
 *   because a `require` the table cannot answer throws at runtime.
 * - **No cross-plugin value imports.** Importing another plugin's runtime
 *   either duplicates an identity that must be shared or asks the table for a
 *   specifier it does not hold. Collaboration goes through cordis services;
 *   type-only imports are erased and are fine.
 * - **File name.** The served URL is `/plugins/<id>/client.js`.
 *
 * The purity gate below is this package's own copy of that rule, so a stray
 * import fails the build here instead of at boot in a browser.
 */

import { readFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { transform } from 'lightningcss'
import type { UserConfig } from 'tsdown'

/**
 * Package name, stamped into the loader handoff and onto injected style tags.
 *
 * Read from package.json rather than restated: the client-modules scanner
 * serves this bundle at `/plugins/<package name>/client.js`, so an id that
 * drifts from the package name yields a 404 the browser reports as a missing
 * plugin rather than as a build mistake.
 */
const ID: string = (JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { name: string }).name

/**
 * The shell's frozen module table, mirroring
 * `@deepseek-ai/dsh-client-web/src/platform` plus the documented runtime
 * exemption. Keep in sync with the harness: a specifier listed here but absent
 * from the running shell throws at materialization.
 */
const PLATFORM_MODULES: readonly string[] = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-web-react',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-attachment',
  '@deepseek-ai/dsh-client-schema-form',
  '@deepseek-ai/dsh-client-runtime/client',
]

/** Virtual id keeping module CSS out of tsdown's own css pipeline. */
const CSS_PREFIX = '\0dsh-css:'
const CSS_SUFFIX = '.mjs'

export default {
  name: `${ID}/client`,
  entry: { client: 'src/client/index.ts' },
  // The browser tsconfig, not the Node one: JSX, DOM libs, and TS-extension
  // imports are all settings the host half must not have.
  tsconfig: 'tsconfig.client.json',
  outDir: 'lib',
  format: 'cjs',
  platform: 'browser',
  target: 'es2024',
  // Types ship from lib/types (tsc); a dts pass here would wrap the
  // banner/footer into the declaration and break parsing.
  dts: false,
  sourcemap: true,
  // The node half is emitted by tsc into the same directory; a clean would
  // delete it.
  clean: false,
  external: [...PLATFORM_MODULES],
  // tsdown auto-externalizes dependencies. Anything not in the module table
  // must inline instead, so the rule is simply the table itself.
  noExternal: (id: string) => (PLATFORM_MODULES.includes(id) ? undefined : true),
  define: {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
    'import.meta.env.MODE': JSON.stringify(process.env.NODE_ENV ?? 'production'),
    'import.meta.env': JSON.stringify({ MODE: process.env.NODE_ENV ?? 'production' }),
  },
  plugins: [
    {
      name: 'billing-bundle-purity',
      resolveId(source: string) {
        if (!source.startsWith('@deepseek-ai/')) return null
        if (PLATFORM_MODULES.includes(source)) return null
        throw new Error(
          `client bundle purity: "${source}" is not a platform module — cross-plugin value `
          + 'imports are forbidden (collaborate through cordis services). Type-only imports '
          + 'are erased and never reach this gate; if this specifier is only needed for its '
          + 'types, import it with `import type`.',
        )
      },
    },
    {
      name: 'billing-css-modules',
      resolveId(source: string, importer: string | undefined) {
        if (!source.endsWith('.module.css')) return null
        const absolute = importer === undefined
          ? source
          : new URL(source, `file://${importer}`).pathname
        return CSS_PREFIX + absolute + CSS_SUFFIX
      },
      async load(this: { addWatchFile: (id: string) => void }, virtualId: string) {
        if (!virtualId.startsWith(CSS_PREFIX)) return null
        const file = virtualId.slice(CSS_PREFIX.length, -CSS_SUFFIX.length)
        this.addWatchFile(file)
        const { code, exports: cssExports } = transform({
          filename: file,
          code: await readFile(file),
          cssModules: { pattern: '[hash]_[local]' },
          minify: true,
        })
        const classMap: Record<string, string> = {}
        for (const [local, exported] of Object.entries(cssExports ?? {})) {
          classMap[local] = exported.name
        }
        const tagId = `${ID}/${basename(file)}`
        // One <style data-plugin> per module file, idempotent under
        // re-evaluation; the loader removes plugin-owned tags on unload.
        return [
          `const css = ${JSON.stringify(code.toString())};`,
          `const tagId = ${JSON.stringify(tagId)};`,
          'if (typeof document !== \'undefined\' && document.querySelector(\'style[data-plugin-css=\' + JSON.stringify(tagId) + \']\') === null) {',
          '  const tag = document.createElement(\'style\');',
          `  tag.dataset.plugin = ${JSON.stringify(ID)};`,
          '  tag.dataset.pluginCss = tagId;',
          '  tag.textContent = css;',
          '  document.head.appendChild(tag);',
          '}',
          `export default ${JSON.stringify(classMap)};`,
        ].join('\n')
      },
    },
  ],
  outputOptions: {
    entryFileNames: 'client.js',
    banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(ID)}, factory: (require) => {`,
    footer: 'return module.exports; } });',
    intro: 'var module = { exports: {} }; var exports = module.exports;',
  },
} satisfies UserConfig
