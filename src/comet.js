'use strict';

const path = require('path');
const { spawn } = require('child_process');
const { createInterface } = require('readline');

function validHost(host) {
  return typeof host === 'string' && host.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/.test(host);
}

class CometReader {
  constructor(file) {
    this.file = file || path.resolve(__dirname, '../assets/CometAddress.exe');
    this.child = null;
    this.pending = null;
    this.retry = 0;
  }

  read(pid, done) {
    if (this.pending || Date.now() < this.retry) return done('');
    if (!this.child) {
      const child = spawn(this.file, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      this.child = child;
      const fail = () => {
        if (this.child !== child) return;
        this.retry = Date.now() + 30000;
        const callback = this.pending;
        this.stop();
        callback?.('');
      };
      child.once('error', fail);
      child.once('exit', fail);
      child.stdin.on('error', fail);
      createInterface({ input: child.stdout }).on('line', host => {
        if (child !== this.child || !this.pending) return;
        clearTimeout(this.timeout);
        const callback = this.pending;
        this.pending = null;
        callback(validHost(host) ? host : '');
      });
    }
    clearTimeout(this.idle);
    this.pending = done;
    this.timeout = setTimeout(() => { this.stop(); done(''); }, 1800);
    this.idle = setTimeout(() => this.stop(), 30000);
    this.child.stdin.write(String(pid) + '\n');
  }

  stop() {
    clearTimeout(this.idle);
    clearTimeout(this.timeout);
    this.pending = null;
    const child = this.child;
    this.child = null;
    if (child) child.kill();
  }
}

module.exports = { CometReader, validHost };
