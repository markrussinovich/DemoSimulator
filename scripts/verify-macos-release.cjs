const { spawnSync } = require('node:child_process');

function run(file, args) {
  const result = spawnSync(file, args, { encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${file} failed: ${result.stderr || result.stdout}`);
  return `${result.stdout}\n${result.stderr}`;
}

function verifyMacRelease(app, team, execute = run) {
  if (!app || !/^[A-Z0-9]{10}$/.test(team ?? '')) throw new Error('Provide the app path and a valid APPLE_TEAM_ID.');
  execute('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--verbose=2', app]);
  const details = execute('/usr/bin/codesign', ['--display', '--verbose=4', app]);
  if (!/^Authority=Developer ID Application: .+$/m.test(details)) throw new Error('The app must have a Developer ID Application signature.');
  if (!details.split(/\r?\n/).includes(`TeamIdentifier=${team}`)) throw new Error('The signing team does not match APPLE_TEAM_ID.');
  if (!/^CodeDirectory .*flags=.*\bruntime\b/m.test(details)) throw new Error('Hardened runtime is required.');
  const timestamp = details.match(/^Timestamp=(.*)$/m)?.[1].trim();
  if (!timestamp || /^none$/i.test(timestamp)) throw new Error('The signature must have a secure timestamp.');
  execute('/usr/bin/lipo', [`${app}/Contents/MacOS/Demo Simulator`, '-verify_arch', 'x86_64', 'arm64']);
  execute('/usr/bin/xcrun', ['stapler', 'validate', app]);
  execute('/usr/sbin/spctl', ['--assess', '--type', 'execute', '--verbose=2', app]);
}

module.exports = { verifyMacRelease };
if (require.main === module) {
  try { verifyMacRelease(process.argv[2], process.env.APPLE_TEAM_ID); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
