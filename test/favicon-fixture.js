'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

module.exports = function fixture(root) {
  const dir = path.join(root, 'Default');
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'Favicons'));
  try {
    db.exec("CREATE TABLE icon_mapping(page_url TEXT,icon_id INTEGER);" +
      "CREATE TABLE favicon_bitmaps(icon_id INTEGER,width INTEGER,height INTEGER,last_updated INTEGER,image_data BLOB);" +
      "INSERT INTO icon_mapping VALUES ('https://www.one.test/page',1),('http://two.test/',1),('https://control-fallback.invalid.evil.test/',1);");
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    db.prepare('INSERT INTO favicon_bitmaps VALUES (1,1,1,1,?)').run(Buffer.from(png, 'base64'));
    return 'data:image/png;base64,' + png;
  } finally { db.close(); }
};
