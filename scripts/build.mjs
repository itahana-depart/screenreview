// 使い方: node scripts/build.mjs [--watch] [--e2e]
import { context } from 'esbuild'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const watch = process.argv.includes('--watch')
const e2e = process.argv.includes('--e2e')
const EXT = 'apps/extension'
const FIG = 'apps/figma-plugin'
const extOut = `${EXT}/${e2e ? 'dist-e2e' : 'dist'}`

const common = {
  bundle: true,
  format: 'iife',
  charset: 'utf8',
  minify: !watch,
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': '"production"' },
}

async function copyExtensionFiles() {
  await cp(`${EXT}/public`, extOut, { recursive: true })
  if (!e2e) return
  // 自動テストではアイコンのクリックを再現できず activeTab が付かないため、テスト用にだけ権限を足す
  const manifest = JSON.parse(await readFile(`${extOut}/manifest.json`, 'utf8'))
  manifest.host_permissions = ['<all_urls>']
  await writeFile(`${extOut}/manifest.json`, JSON.stringify(manifest, null, 2))
}

/** 配布物に、本体と組み込んだ部品の著作権表示を入れる */
async function writeLicenses(out, names) {
  const require = createRequire(import.meta.url)
  // scheduler は react-dom の依存で、直接は参照できない
  const paths = [dirname(require.resolve('react-dom/package.json'))]
  const parts = await Promise.all(names.map(async (name) => {
    let dir = dirname(require.resolve(name, { paths: [process.cwd(), ...paths] }))
    while (!existsSync(`${dir}/LICENSE`)) {
      if (dir === dirname(dir)) throw new Error(`${name} の LICENSE が見つかりません`)
      dir = dirname(dir)
    }
    return `${name}\n\n${(await readFile(`${dir}/LICENSE`, 'utf8')).trim()}`
  }))
  const own = `ScreenReview\n\n${(await readFile('LICENSE', 'utf8')).trim()}`
  await writeFile(out, [own, ...parts].join(`\n\n${'-'.repeat(60)}\n\n`) + '\n')
}

/** Figma のプラグイン画面は1つの HTML にまとめる必要がある */
const inlineUi = {
  name: 'inline-ui',
  setup(build) {
    build.onEnd(async (result) => {
      const js = result.outputFiles?.[0]?.text
      if (js === undefined) return
      const html = await readFile(`${FIG}/src/ui.html`, 'utf8')
      await writeFile(`${FIG}/dist/ui.html`, html.replace('/*__UI_JS__*/', () => js.replace(/<\/script/gi, '<\\/script')))
    })
  },
}

await rm(extOut, { recursive: true, force: true })
await mkdir(extOut, { recursive: true })
await mkdir(`${FIG}/dist`, { recursive: true })
await copyExtensionFiles()
await Promise.all([
  writeLicenses(`${extOut}/LICENSES.txt`, ['react', 'react-dom', 'scheduler', 'fflate']),
  writeLicenses(`${FIG}/dist/LICENSES.txt`, ['fflate']),
])

const contexts = await Promise.all([
  context({ ...common, target: 'chrome120', jsx: 'automatic', loader: { '.css': 'text' }, entryPoints: { content: `${EXT}/src/content.tsx`, background: `${EXT}/src/background.ts` }, outdir: extOut }),
  context({ ...common, target: 'es2017', entryPoints: { code: `${FIG}/src/code.ts` }, outdir: `${FIG}/dist` }),
  context({ ...common, target: 'chrome120', entryPoints: [`${FIG}/src/ui.ts`], write: false, plugins: [inlineUi] }),
])
if (watch) {
  await Promise.all(contexts.map((c) => c.watch()))
} else {
  await Promise.all(contexts.map((c) => c.rebuild()))
  await Promise.all(contexts.map((c) => c.dispose()))
}
