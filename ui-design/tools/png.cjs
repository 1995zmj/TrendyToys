'use strict';

const { homedir } = require('node:os');
const path = require('node:path');
const runtime = path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules');
module.exports = require(require.resolve('pngjs', { paths: [__dirname, runtime] }));
