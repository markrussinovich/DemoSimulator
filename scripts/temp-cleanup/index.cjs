const fs = require('node:fs');

// temp passes literal generated paths and the legacy rimraf retry option.
function options(value) {
  return { recursive: true, force: true, maxRetries: value?.maxBusyTries ?? 3 };
}
function cleanup(file, value, callback) {
  if (typeof value === 'function') { callback = value; value = undefined; }
  fs.rm(file, options(value), callback);
}
cleanup.sync = (file, value) => fs.rmSync(file, options(value));
module.exports = cleanup;
