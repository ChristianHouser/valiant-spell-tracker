const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const www = path.join(root, 'www');

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(from, to);
    else fs.copyFileSync(from, to);
  }
}

fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
fs.writeFileSync(path.join(www, 'index.html'), html.replace('viewport-fit=cover', 'viewport-fit=contain'));
fs.copyFileSync(path.join(root, 'app.js'), path.join(www, 'app.js'));
fs.copyFileSync(path.join(root, 'icon.png'), path.join(www, 'icon.png'));
copyDir(path.join(root, 'vendor'), path.join(www, 'vendor'));
copyDir(path.join(root, 'fonts'), path.join(www, 'fonts'));
console.log('Copied the app into www/');
