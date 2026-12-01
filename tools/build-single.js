/* 将 index.html 及其本地 CSS/JS/Vue 依赖打包为一个可双击离线打开的 HTML。 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const input = path.join(root, 'index.html');
const output = path.join(root, '梁钢筋翻样.html');

let html = fs.readFileSync(input, 'utf8');

html = html.replace(
  /<link\s+rel="stylesheet"\s+href="styles\.css"\s*>/,
  () => `<style>\n${fs.readFileSync(path.join(root, 'styles.css'), 'utf8')}\n</style>`
);

const scriptFiles = [
  'vendor/vue.global.prod.js',
  'js/rebar-data.js',
  'js/rebar-calc.js',
  'js/rebar-nest.js',
  'js/rebar-engine.js',
  'js/app.js'
];

for (const file of scriptFiles) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const tag = new RegExp(`<script\\s+src="${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"></script>`);
  if (!tag.test(html)) throw new Error(`Missing script tag for ${file}`);
  if (source.includes('</script>')) throw new Error(`${file} contains </script>; inline safely first`);
  html = html.replace(tag, () => `<script>\n/* ${file} */\n${source}\n</script>`);
}

if (/<script[^>]+src=/.test(html) || /<link[^>]+href=/.test(html)) {
  throw new Error('Single-file build still contains external references');
}

fs.writeFileSync(output, html, 'utf8');
const stat = fs.statSync(output);
console.log(`Built ${output} (${(stat.size / 1024).toFixed(1)} KiB)`);
