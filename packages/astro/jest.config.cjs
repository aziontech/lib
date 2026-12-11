/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  displayName: 'Astro',
  preset: 'ts-jest',
  transform: {
    '^.+\\.(t|j)s?$': [
      'ts-jest',
      {
        tsconfig: { module: 'commonjs', moduleResolution: 'node', esModuleInterop: true, types: ['node'] },
        diagnostics: false,
      },
    ],
  },
  testPathIgnorePatterns: ['/node_modules/', '/dist/'],
  testEnvironment: 'node',
};
