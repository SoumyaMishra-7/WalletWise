module.exports = {
    testEnvironment: 'node',
    setupFilesAfterEnv: ['./tests/setup.js'],
    testTimeout: 30000,
    // Each test suite owns an in-memory replica set. Keep parallel CI jobs
    // within the memory available on standard GitHub-hosted runners.
    maxWorkers: 2,
    verbose: true,
};
