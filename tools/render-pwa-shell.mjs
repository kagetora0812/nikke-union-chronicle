// Generate the native UNION MATCH app shell from this repository's canonical HTML.
// Run after a change to index.html's markup: node tools/render-pwa-shell.mjs > /path/to/nikke-union-match/chronicle/index.html
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
if(!source.includes('<head>')||!/(?:src="\.\/chronicle-app\.js)(?:\?[^"]*)?"/.test(source)||!source.includes('href="./chronicle.css"')||source.includes('name="robots"'))throw Error('Unexpected canonical page markup');
process.stdout.write(source.replace('<head>','<head><base href="https://kagetora0812.github.io/nikke-union-chronicle/"><meta name="robots" content="noindex,follow"><!-- Generated from the canonical Chronicle HTML; use its shared CSS and app module. -->'));
