/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/**/*.d.ts',
    '!src/**/__tests__/**',
  ],
  coverageThreshold: {
    global: {
      lines: 80,
    },
    './src/domain/': {
      lines: 100,
    },
    './src/ingestion/': {
      lines: 100,
    },
  },
  testPathIgnorePatterns: ['/node_modules/', '/dist/', '<rootDir>/scripts/'],
};
