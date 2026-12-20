// Pure logic only (session, parsing, forms): the Node preset needs no native-module mocks.
// Switch to the `jest-expo` (React Native) preset when component tests are added.
module.exports = {
  preset: 'jest-expo/node',
  testMatch: ['<rootDir>/src/**/__tests__/**/*.test.ts'],
};
