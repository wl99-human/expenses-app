const path = require('node:path');

module.exports = function babelConfig(api) {
  api.cache(true);
  const expoPackageDir = path.dirname(require.resolve('expo/package.json'));
  return {
    presets: [require.resolve('babel-preset-expo', { paths: [expoPackageDir, __dirname] })],
  };
};
