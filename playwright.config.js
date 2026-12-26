'use strict';

const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
    testDir: './tests',
    testMatch: /.*\.spec\.js$/,
    snapshotDir: './tests/snapshots',
    snapshotPathTemplate: '{snapshotDir}/{projectName}/{arg}{ext}',
    timeout: 20000,
    expect: {
        toHaveScreenshot: {
            animations: 'disabled',
            caret: 'hide',
            maxDiffPixelRatio: 0.02
        }
    },
    use: {
        baseURL: 'http://127.0.0.1:4173',
        timezoneId: 'UTC',
        locale: 'en-US'
    },
    webServer: {
        command: process.env.SKIP_BUILD === '1'
            ? 'node scripts/serve-dist.js'
            : 'node scripts/build.js && node scripts/serve-dist.js',
        port: 4173,
        reuseExistingServer: !process.env.CI
    },
    projects: [
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'] }
        },
        {
            name: 'webkit',
            use: { ...devices['Desktop Safari'] }
        },
        {
            name: 'firefox',
            use: { ...devices['Desktop Firefox'] }
        }
    ]
});
