const { build } = require('./package.json');

module.exports = {
  ...build,
  appId: 'com.modrelay.desktop.nexus-test',
  productName: 'Ember Nexus Test',
  directories: { output: 'release/nexus-test' },
  nsis: { ...build.nsis, artifactName: 'Ember-Nexus-Test-${version}-Windows-${arch}-Setup.${ext}' },
  portable: { artifactName: 'Ember-Nexus-Test-${version}-Windows-${arch}.${ext}' },
};
