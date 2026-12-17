'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { validHost } = require('./comet');

// The indexed range from "/" to "0" matches a slash after the exact hostname.
// Only the bitmap leaves SQLite.
const query = [
  'SELECT image_data FROM favicon_bitmaps',
  'WHERE icon_id IN (SELECT icon_id FROM icon_mapping WHERE page_url >= ? AND page_url < ?)',
  'AND width BETWEEN 1 AND 256 AND height BETWEEN 1 AND 256',
  'AND length(image_data) BETWEEN 24 AND 262144',
  "AND substr(image_data,1,8) = X'89504E470D0A1A0A'",
  'ORDER BY last_updated DESC, abs(width-32) LIMIT 1'
].join(' ');

class SiteIcons {
  constructor(root = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Perplexity', 'Comet', 'User Data')) {
    this.root = root;
    this.cache = new Map();
  }

  clear() { this.cache.clear(); }

  get(hosts) {
    const now = Date.now();
    const result = {};
    const missing = new Set();
    for (const host of hosts) {
      if (!validHost(host)) continue;
      const item = this.cache.get(host);
      if (item && item.until > now) result[host] = item.icon;
      else missing.add(host);
    }
    if (!missing.size) return result;
    for (const host of missing) {
      result[host] = '';
      this.cache.set(host, { icon: '', until: now + 30000 });
    }

    let profiles;
    try {
      profiles = ['Default', ...fs.readdirSync(this.root).filter(p => /^Profile \d+$/.test(p))];
    } catch { return result; }
    for (const profile of profiles) {
      if (!missing.size) break;
      let db;
      try {
        const file = path.join(this.root, profile, 'Favicons');
        if (!fs.existsSync(file)) continue;
        // Best-effort read without competing with Comet for a database lock.
        const { DatabaseSync } = require('node:sqlite');
        db = new DatabaseSync(pathToFileURL(file).href + '?immutable=1', { readOnly: true, timeout: 0 });
        const stmt = db.prepare(query);
        for (const host of missing) {
          for (const prefix of ['https://', 'http://', 'https://www.', 'http://www.']) {
            const origin = prefix + host;
            const row = stmt.get(origin + '/', origin + '0');
            if (!row) continue;
            const icon = 'data:image/png;base64,' + Buffer.from(row.image_data).toString('base64');
            result[host] = icon;
            this.cache.set(host, { icon, until: now + 900000 });
            missing.delete(host);
            break;
          }
        }
      } catch {
        // A missing, changing or incompatible cache must never interrupt tracking.
      } finally { db?.close(); }
    }
    return result;
  }
}

module.exports = { SiteIcons };
