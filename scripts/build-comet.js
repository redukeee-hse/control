'use strict';

const path = require('path');
const { execFileSync } = require('child_process');
const net = path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
const references = ['WindowsBase', 'UIAutomationClient', 'UIAutomationTypes'];
execFileSync(path.join(net, 'csc.exe'), [
  '/nologo', '/optimize+', '/out:' + path.resolve('assets/CometAddress.exe'),
  ...references.map(name => '/reference:' + path.join(net, 'WPF', name + '.dll')),
  '/reference:System.Drawing.dll',
  path.resolve('scripts/AppIcons.cs'), path.resolve('scripts/CometAddress.cs')
], { stdio: 'inherit', windowsHide: true });
