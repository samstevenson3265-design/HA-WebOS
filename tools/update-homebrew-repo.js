/*
 * Copies the built .ipk into webosbrew/ and rewrites webosbrew/apps.json,
 * the listing the Homebrew Channel reads.
 *
 * Usage: npm run release   (builds the .ipk first, then runs this)
 * Then commit and push; the Homebrew Channel will offer the new version.
 */
'use strict';

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');

var OWNER_REPO = 'samstevenson3265-design/HA-WebOS';
var RAW = 'https://raw.githubusercontent.com/' + OWNER_REPO + '/main/';
var SHORT = 'Home Assistant on your TV: rooms, lights, heating, media, cameras and sensors, made for the remote.';

var root = path.join(__dirname, '..');
var appinfo = JSON.parse(fs.readFileSync(path.join(root, 'app', 'appinfo.json'), 'utf8'));
var ipkName = appinfo.id + '_' + appinfo.version + '_all.ipk';
var built = path.join(root, 'dist', ipkName);

if (!fs.existsSync(built)) {
  console.error('Missing ' + built + ' - run "npm run package" first.');
  process.exit(1);
}

var outDir = path.join(root, 'webosbrew');
fs.readdirSync(outDir).forEach(function (f) {
  if (/\.ipk$/.test(f) && f !== ipkName) fs.unlinkSync(path.join(outDir, f));
});

var ipk = fs.readFileSync(built);
fs.writeFileSync(path.join(outDir, ipkName), ipk);

var listing = {
  paging: { page: 1, count: 1, maxPage: 1, itemsTotal: 1 },
  packages: [
    {
      id: appinfo.id,
      title: appinfo.title,
      iconUri: RAW + 'webosbrew/icon160.png',
      shortDescription: SHORT,
      category: 'utility',
      pool: 'main',
      manifest: {
        id: appinfo.id,
        version: appinfo.version,
        type: appinfo.type,
        title: appinfo.title,
        appDescription: SHORT,
        iconUri: RAW + 'webosbrew/icon160.png',
        sourceUrl: 'https://github.com/' + OWNER_REPO,
        rootRequired: false,
        ipkUrl: RAW + 'webosbrew/' + ipkName,
        ipkSize: ipk.length,
        ipkHash: { sha256: crypto.createHash('sha256').update(ipk).digest('hex') }
      }
    }
  ]
};

fs.writeFileSync(path.join(outDir, 'apps.json'), JSON.stringify(listing, null, 2) + '\n');
console.log('webosbrew/apps.json -> ' + appinfo.title + ' ' + appinfo.version + ' (' + listing.packages[0].manifest.ipkHash.sha256 + ')');
