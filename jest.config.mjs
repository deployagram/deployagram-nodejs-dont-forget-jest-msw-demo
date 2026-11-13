/** @type {import('jest').Config} */
export default {
  // Jest runs in CommonJS mode, so it needs no --experimental-vm-modules flag. The Deployagram libraries ship CJS builds.
  transform: {
    '^.+\\.ts$': ['@swc/jest', { jsc: { parser: { syntax: 'typescript' }, target: 'es2022' }, module: { type: 'commonjs' } }],
  },
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  testMatch: ['<rootDir>/test/**/*.test.ts'],
  // Each test file starts its own Kafka container, so run them one after another.
  maxWorkers: 1,
  testTimeout: 30_000,
};
