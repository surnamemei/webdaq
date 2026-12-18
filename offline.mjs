import fs from 'node:fs'
const html = fs.readFileSync('dist/index.html', 'utf8')
const page = html
  .replace(
    /<link rel="stylesheet"[^>]+href="([^"]+)">/,
    (_, url) => '<style>' + fs.readFileSync('dist/' + url, 'utf8') + '</style>',
  )
  .replace(
    /<script type="module"[^>]+src="([^"]+)"><\/script>/,
    (_, url) =>
      '<script type="module">' +
      fs.readFileSync('dist/' + url, 'utf8') +
      '</script>',
  )
if (page.includes('./assets/')) throw Error('external file')
fs.writeFileSync('dist/WebDAQ.html', page)
