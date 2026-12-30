module.exports = {
  testEnvironment: 'jsdom',
  roots: ['<rootDir>/src', '<rootDir>'],
  testMatch: [
    '<rootDir>/src/**/*.test.{js,jsx,ts,tsx}',
    '<rootDir>/electron/**/*.test.{js,jsx,ts,tsx}',
    '<rootDir>/tests/**/*.test.{js,jsx,ts,tsx}',
  ],
  transform: {
    '^.+\\.(js|jsx|ts|tsx)$': 'babel-jest',
  },
  transformIgnorePatterns: [
    // Transform ES modules in node_modules that are used by tests.
    '[/\\\\]node_modules[/\\\\](?!.*node-polyfills).+\\.(js|jsx|ts|tsx)$',
  ],
  moduleNameMapper: {
    // Mock CSS imports so Jest doesn't try to parse them.
    '\\.(css|scss|sass)$': 'identity-obj-proxy',
    // Mock static asset imports.
    '\\.(jpg|jpeg|png|gif|webp|svg|ico)$': '<rootDir>/src/__mocks__/fileMock.js',
  },
  setupFilesAfterEnv: ['<rootDir>/src/setupTests.js'],
  // Define __APP_VERSION__ so appVersion.js doesn't need require().
  globals: {
    __APP_VERSION__: require('./package.json').version,
    __APP_EDITION__: 'free',
  },
  collectCoverageFrom: ['src/**/*.{js,jsx,ts,tsx}', '!src/**/*.test.{js,jsx,ts,tsx}'],
  watchPlugins: [],
};
