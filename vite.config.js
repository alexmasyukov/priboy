import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

// The production build can also be opened locally via file://.
export default defineConfig({
  build: {
    assetsInlineLimit: 100000,
    modulePreload: false,
    cssCodeSplit: false
  },
  plugins: [{
    name: 'portable-game',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const page = bundle['index.html']

      const licenses = ['three', 'cannon-es', '@fontsource-variable/manrope'].map(name =>
        readFileSync('node_modules/' + name + '/LICENSE', 'utf8')
      )

      licenses.push(readFileSync('fluid/NOTICE.txt', 'utf8'))

      for (const [file, asset] of Object.entries(bundle)) {
        if (asset.type === 'chunk' && asset.isEntry) {
          const code = asset.code.replaceAll('</script', '<\\/script')

          page.source = page.source.replace(
            /<script type="module"[^>]*><\/script>/,
            () => '<script type="module">' + code + '</script>'
          )

          delete bundle[file]
        }

        if (file.endsWith('.css')) {
          page.source = page.source.replace(/<link rel="stylesheet"[^>]*>/, () => '<style>' + asset.source + '</style>')
          delete bundle[file]
        }
      }

      page.source += '\n<!--\n' + licenses.join('\n') + '\n-->\n'
    }
  }]
})
