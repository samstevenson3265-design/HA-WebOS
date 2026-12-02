// Fails if any app or service file uses syntax newer than ES5, so the app
// still runs on older webOS TVs (Chromium 38-53) and their Node services.
'use strict';

const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const root = path.join(__dirname, '..');
const dirs = ['app/js', 'service'];
let bad = 0;

dirs.forEach(d => {
  fs.readdirSync(path.join(root, d)).filter(f => f.endsWith('.js')).forEach(f => {
    const file = path.join(d, f);
    try {
      acorn.parse(fs.readFileSync(path.join(root, file), 'utf8'), { ecmaVersion: 5 });
    } catch (e) {
      bad++;
      console.error('Not ES5: ' + file + ' (' + e.message + ')');
    }
  });
});

if (bad) process.exit(1);
console.log('All app and service files are ES5.');
