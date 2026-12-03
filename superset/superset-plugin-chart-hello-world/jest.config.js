// Inside the Superset repo, @superset-ui/core and chart-controls are used
// straight from their TypeScript sources (npm workspaces). They need the same
// jsdom environment, transforms and module mapping as Superset's own tests,
// so the plugin reuses the jest config of superset-frontend and only narrows
// it down to this package.
const base = require('../../jest.config');

module.exports = {
  ...base,
  rootDir: '../..',
  roots: ['<rootDir>/packages/superset-plugin-chart-hello-world'],
  collectCoverage: false,
  coverageThreshold: undefined,
  reporters: ['default'],
  moduleNameMapper: {
    ...base.moduleNameMapper,
    '\\.(gif|ttf|eot|png|jpg)$':
      '<rootDir>/packages/superset-plugin-chart-hello-world/test/__mocks__/mockExportString.js',
  },
};
