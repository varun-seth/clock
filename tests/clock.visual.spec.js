'use strict';

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

// Deterministic watchmaker's 10:10:35 pose (Monday, Jan 15, 2024 UTC)
const FIXED_TIMESTAMP = Date.UTC(2024, 0, 15, 10, 10, 35, 0);

const VISUAL_SCENARIOS = [
    { name: 'pill-dark-ipad', hash: '#style=pill&theme=dark&date=true&seconds=true&secondsMode=digital', viewport: { width: 1024, height: 768 }, expectDate: 'outside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'oval-dark-ipad', hash: '#style=oval&theme=dark&date=true&seconds=true&secondsMode=digital', viewport: { width: 1024, height: 768 }, expectDate: 'outside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'roman-dark-ipad', hash: '#style=roman&theme=dark&date=true&seconds=true&secondsMode=digital', viewport: { width: 1024, height: 768 }, expectDate: 'outside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'ank-dark-ipad', hash: '#style=ank&theme=dark&date=true&seconds=true&secondsMode=digital', viewport: { width: 1024, height: 768 }, expectDate: 'outside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'ank-light-ipad', hash: '#style=ank&theme=light&date=true&seconds=true&secondsMode=digital', viewport: { width: 1024, height: 768 }, expectDate: 'outside', expectSeconds: true, expectTheme: 'light' },
    { name: 'pike-light-ipad', hash: '#style=pike&theme=light&date=true&seconds=true&secondsMode=digital', viewport: { width: 1024, height: 768 }, expectDate: 'outside', expectSeconds: true, expectTheme: 'light' },
    { name: 'ank-no-date-ipad', hash: '#style=ank&theme=dark&date=false&seconds=true&secondsMode=digital', viewport: { width: 1024, height: 768 }, expectDate: 'hidden', expectSeconds: true, expectTheme: 'dark' },
    { name: 'pill-no-seconds-ipad', hash: '#style=pill&theme=dark&date=true&seconds=false&secondsMode=digital', viewport: { width: 1024, height: 768 }, expectDate: 'outside', expectSeconds: false, expectTheme: 'dark' },
    { name: 'ank-dark-iphone4s-portrait', hash: '#style=ank&theme=dark&date=true&seconds=true&secondsMode=digital', viewport: { width: 320, height: 480 }, expectDate: 'outside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'pill-dark-iphone4s-landscape', hash: '#style=pill&theme=dark&date=true&seconds=true&secondsMode=digital', viewport: { width: 480, height: 320 }, expectDate: 'outside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'ank-dark-ipad-portrait', hash: '#style=ank&theme=dark&date=true&seconds=true&secondsMode=digital', viewport: { width: 768, height: 1024 }, expectDate: 'outside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'ank-dark-modern-ipad-landscape', hash: '#style=ank&theme=dark&date=true&seconds=true&secondsMode=digital', viewport: { width: 1194, height: 834 }, expectDate: 'outside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'ank-dark-modern-ipad-portrait', hash: '#style=ank&theme=dark&date=true&seconds=true&secondsMode=digital', viewport: { width: 834, height: 1194 }, expectDate: 'outside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'ank-dark-modern-phone-portrait', hash: '#style=ank&theme=dark&date=true&seconds=true&secondsMode=digital', viewport: { width: 390, height: 844 }, expectDate: 'outside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'ank-dark-desktop-wide', hash: '#style=ank&theme=dark&date=true&seconds=true&secondsMode=digital', viewport: { width: 1280, height: 720 }, expectDate: 'outside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'ank-date-inside-square', hash: '#style=ank&theme=dark&date=true&seconds=true&secondsMode=digital', viewport: { width: 600, height: 600 }, expectDate: 'inside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'roman-date-inside-square', hash: '#style=roman&theme=dark&date=true&seconds=true&secondsMode=digital', viewport: { width: 600, height: 600 }, expectDate: 'inside', expectSeconds: true, expectTheme: 'dark' }
];

async function captureAndVerifyScreenshot(page, testInfo, fileName) {
    const galleryDir = path.join('test-results', 'playwright-gallery', testInfo.project.name);
    fs.mkdirSync(galleryDir, { recursive: true });
    await page.screenshot({ path: path.join(galleryDir, fileName), animations: 'disabled' });

    const snapshotPath = testInfo.snapshotPath(fileName);
    const shouldCompare =
        fs.existsSync(snapshotPath) ||
        testInfo.config.updateSnapshots === 'all' ||
        testInfo.config.updateSnapshots === 'changed';

    if (shouldCompare) {
        await expect(page).toHaveScreenshot(fileName);
    }
}

test.describe('Clock visual & functional regression suite (built dist/)', () => {
    test.beforeEach(async ({ page }) => {
        await page.addInitScript(({ ts }) => {
            const OriginalDate = Date;
            function FixedDate() {
                if (arguments.length === 0) {
                    return new OriginalDate(ts);
                }
                return new (Function.prototype.bind.apply(OriginalDate, [null].concat(Array.prototype.slice.call(arguments))))();
            }
            FixedDate.prototype = OriginalDate.prototype;
            FixedDate.now = function () { return ts; };
            FixedDate.UTC = OriginalDate.UTC;
            FixedDate.parse = OriginalDate.parse;
            window.Date = FixedDate;
        }, { ts: FIXED_TIMESTAMP });
    });

    for (const scenario of VISUAL_SCENARIOS) {
        test(`renders ${scenario.name}`, async ({ page }, testInfo) => {
            const pageErrors = [];
            page.on('pageerror', (err) => pageErrors.push(err.message));

            await page.setViewportSize(scenario.viewport);
            await page.goto('/index.html' + scenario.hash);
            await page.locator('#clockContainer').waitFor();

            const state = await page.evaluate(() => {
                const container = document.getElementById('theme-container');
                const clock = document.getElementById('clockContainer');
                const center = document.getElementById('center');
                const clockBox = clock.getBoundingClientRect();
                const centerBox = center.getBoundingClientRect();
                const bodyBg = window.getComputedStyle(document.body).backgroundColor;

                const hands = ['hour', 'minute', 'second'].map((id) => {
                    const el = document.getElementById(id);
                    const wrapper = document.getElementById(id + '-wrapper');
                    const box = el.getBoundingClientRect();
                    return {
                        id,
                        width: box.width,
                        height: box.height,
                        wrapperDisplay: window.getComputedStyle(wrapper).display,
                        wrapperTransform: window.getComputedStyle(wrapper).transform
                    };
                });

                const dateDisplay = document.getElementById('dateDisplay');
                const dateContainer = document.getElementById('dateContainer');
                const dateDisplayBox = dateDisplay.getBoundingClientRect();

                return {
                    legendCount: document.querySelectorAll('.legend-arm').length,
                    bodyBg,
                    clockWidth: clockBox.width,
                    clockHeight: clockBox.height,
                    clockCenterX: clockBox.left + clockBox.width / 2,
                    clockCenterY: clockBox.top + clockBox.height / 2,
                    pivotX: centerBox.left + centerBox.width / 2,
                    pivotY: centerBox.top + centerBox.height / 2,
                    hands,
                    hideDate: container.classList.contains('hide-date'),
                    dateInside: container.classList.contains('date-inside'),
                    dateParentId: dateDisplay.parentNode ? dateDisplay.parentNode.id : '',
                    dateContainerDisplay: window.getComputedStyle(dateContainer).display,
                    dateWidth: dateDisplayBox.width,
                    dateHeight: dateDisplayBox.height,
                    dateText: document.getElementById('dateNumber').textContent
                };
            });

            expect(pageErrors).toEqual([]);
            expect(state.legendCount).toBe(12);
            expect(Math.abs(state.clockWidth - state.clockHeight)).toBeLessThanOrEqual(1);
            expect(Math.abs(state.clockCenterX - state.pivotX)).toBeLessThanOrEqual(1.5);
            expect(Math.abs(state.clockCenterY - state.pivotY)).toBeLessThanOrEqual(1.5);

            const expectedBg = scenario.expectTheme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)';
            expect(state.bodyBg).toBe(expectedBg);

            for (const hand of state.hands) {
                if (hand.id === 'second' && !scenario.expectSeconds) {
                    expect(hand.wrapperDisplay).toBe('none');
                } else {
                    expect(hand.width).toBeGreaterThan(0);
                    expect(hand.height).toBeGreaterThan(0);
                    expect(hand.wrapperTransform).not.toBe('none');
                }
            }

            if (scenario.expectDate === 'hidden') {
                expect(state.hideDate).toBe(true);
                expect(state.dateContainerDisplay).toBe('none');
            } else if (scenario.expectDate === 'inside') {
                expect(state.hideDate).toBe(false);
                expect(state.dateInside).toBe(true);
                expect(state.dateParentId).toBe('clockContainer');
                expect(state.dateText).toBe('15');
            } else {
                expect(state.hideDate).toBe(false);
                expect(state.dateInside).toBe(false);
                expect(state.dateParentId).toBe('dateContainer');
                expect(state.dateWidth).toBeGreaterThan(0);
                expect(state.dateHeight).toBeGreaterThan(0);
                expect(state.dateText).toBe('15');
            }

            await captureAndVerifyScreenshot(page, testInfo, scenario.name + '.png');
        });
    }

    test('settings modal live preview, cancel revert, hash persistence, and legacy query fallback', async ({ page }, testInfo) => {
        const pageErrors = [];
        page.on('pageerror', (err) => pageErrors.push(err.message));

        await page.setViewportSize({ width: 1024, height: 768 });
        // Verify legacy ?query URLs still load properly for backward compatibility
        await page.goto('/index.html?style=pill&theme=dark&date=true&seconds=true&secondsMode=digital');
        await page.locator('#clockContainer').waitFor();

        // Click clock face to reveal Settings button, then open modal
        await page.locator('#mainContainer').click({ position: { x: 100, y: 100 } });
        await expect(page.locator('#settingsButton')).toHaveClass(/visible/);
        await page.locator('#settingsButton').click();
        await expect(page.locator('#settingsOverlay')).not.toHaveClass(/hidden/);

        await captureAndVerifyScreenshot(page, testInfo, 'settings-modal-dark.png');

        // Live preview changes theme & style immediately
        await page.locator('#styleSelect').selectOption('roman');
        await page.locator('#themeSelect').selectOption('light');
        await expect(page.locator('#theme-container')).toHaveClass(/roman/);
        await expect(page.locator('#theme-container')).toHaveClass(/theme-light/);

        // Cancel reverts preview
        await page.locator('#cancelButton').click();
        await expect(page.locator('#settingsOverlay')).toHaveClass(/hidden/);
        await expect(page.locator('#theme-container')).toHaveClass(/pill/);
        await expect(page.locator('#theme-container')).toHaveClass(/theme-dark/);

        // Reopen, save, and verify privacy-preserving #hash URL (no ?query)
        await page.locator('#mainContainer').click({ position: { x: 100, y: 100 } });
        await page.locator('#settingsButton').click();
        await page.locator('#styleSelect').selectOption('ank');
        await page.locator('#themeSelect').selectOption('light');
        await page.locator('#dateCheckbox').uncheck();
        await page.locator('#saveButton').click();

        await expect(page.locator('#settingsOverlay')).toHaveClass(/hidden/);
        await expect(page.locator('#theme-container')).toHaveClass(/ank/);
        await expect(page.locator('#theme-container')).toHaveClass(/theme-light/);
        await expect(page.locator('#theme-container')).toHaveClass(/hide-date/);

        const urlInfo = await page.evaluate(() => ({
            search: window.location.search,
            hash: window.location.hash
        }));
        expect(urlInfo.search).toBe('');
        expect(urlInfo.hash).toContain('style=ank');
        expect(urlInfo.hash).toContain('theme=light');
        expect(urlInfo.hash).toContain('date=false');
        expect(pageErrors).toEqual([]);
    });
});
