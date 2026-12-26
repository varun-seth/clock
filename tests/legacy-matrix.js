'use strict';

/**
 * Legacy multi-generation Chrome visual & functional verification runner
 * (Chrome 48 / 80 / 124).
 *
 * - Speaks BOTH JSON Wire Protocol (ChromeDriver 2.21 / Chrome 48) and W3C WebDriver (80 / 124).
 * - Freezes wall-clock Date to 2024-01-15 10:10:35 for deterministic pixel-level comparisons,
 *   plus runs a dedicated live-clock check to prove the hands actually tick.
 * - Compares every screenshot pixel-by-pixel against tests/snapshots/chrome-<version>/ using
 *   pixelmatch + pngjs, and generates a side-by-side Expected / Actual / Diff gallery.html.
 */

const fs = require('fs');
const http = require('http');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const WEBDRIVER_BASE = (process.env.WEBDRIVER_URL || 'http://127.0.0.1:4444').replace(/\/$/, '');
const CHROME_LABEL = process.env.CHROME_VERSION || 'legacy';
const UPDATE_SNAPSHOTS = process.env.UPDATE_SNAPSHOTS === '1' || process.env.UPDATE_SNAPSHOTS === 'true';
const MAX_DIFF_PIXEL_RATIO = Number(process.env.MAX_DIFF_PIXEL_RATIO || 0.02);
const APP_PORT = Number(process.env.APP_PORT || 4174);
const APP_HOST = process.env.APP_HOST || '127.0.0.1';
const OUT_DIR = path.join(ROOT, 'test-results', 'chrome-' + CHROME_LABEL);
const SNAPSHOT_DIR = path.join(ROOT, 'tests', 'snapshots', 'chrome-' + CHROME_LABEL);

let resolvedWebDriverUrl = WEBDRIVER_BASE;

function tryRequire(name) {
    try {
        return require(name);
    } catch (e) {
        return null;
    }
}

const pixelmatchMod = tryRequire('pixelmatch');
const pixelmatch = pixelmatchMod ? (pixelmatchMod.default || pixelmatchMod) : null;
const pngjsMod = tryRequire('pngjs');
const PNG = pngjsMod ? pngjsMod.PNG : null;

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webmanifest': 'application/manifest+json'
};

// Pure ES5 harness shim injected ONLY by the local test server (never in deployed dist/)
// Captures uncaught boot/runtime errors and optionally freezes Date to 2024-01-15 10:10:35.
const ERROR_TRAP_SCRIPT =
    '<script>(function(){window.__clockErrors=[];window.onerror=function(m){window.__clockErrors.push(String(m));};})();</script>';

const FREEZE_DATE_SCRIPT =
    '<script>(function(){' +
    'window.__clockErrors=[];window.onerror=function(m){window.__clockErrors.push(String(m));};' +
    'var OriginalDate=window.Date;' +
    'var fixedMs=new OriginalDate(2024,0,15,10,10,35,0).getTime();' +
    'function FixedDate(a,b,c,d,e,f,g){' +
    'if(!(this instanceof FixedDate)){return new OriginalDate(fixedMs).toString();}' +
    'if(arguments.length===0){return new OriginalDate(fixedMs);}' +
    'if(arguments.length===1){return new OriginalDate(a);}' +
    'return new OriginalDate(a,b,c!==undefined?c:1,d||0,e||0,f||0,g||0);' +
    '}' +
    'FixedDate.prototype=OriginalDate.prototype;' +
    'FixedDate.now=function(){return fixedMs;};' +
    'FixedDate.UTC=OriginalDate.UTC;' +
    'FixedDate.parse=OriginalDate.parse;' +
    'window.Date=FixedDate;' +
    '})();</script>';

function startStaticServer() {
    return new Promise((resolve, reject) => {
        const server = http.createServer((req, res) => {
            const rawUrl = req.url || '/';
            const qIndex = rawUrl.indexOf('?');
            const urlPath = qIndex === -1 ? rawUrl : rawUrl.slice(0, qIndex);
            const queryStr = qIndex === -1 ? '' : rawUrl.slice(qIndex + 1);
            const isLiveMode = queryStr.indexOf('__live=1') !== -1;

            const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
            const filePath = path.join(DIST, rel);
            if (!filePath.startsWith(DIST) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
                res.writeHead(404);
                res.end('Not found');
                return;
            }

            const ext = path.extname(filePath).toLowerCase();
            if (rel === 'index.html') {
                const html = fs.readFileSync(filePath, 'utf8');
                const shim = isLiveMode ? ERROR_TRAP_SCRIPT : FREEZE_DATE_SCRIPT;
                const injected = html.replace(/<head>/i, '<head>' + shim);
                res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
                res.end(injected);
                return;
            }

            res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
            fs.createReadStream(filePath).pipe(res);
        });
        server.on('error', reject);
        server.listen(APP_PORT, '0.0.0.0', () => resolve(server));
    });
}

function httpJson(method, fullUrl, body) {
    return new Promise((resolve, reject) => {
        const parsed = new URL(fullUrl);
        const payload = body !== undefined ? JSON.stringify(body) : null;
        const req = http.request({
            hostname: parsed.hostname,
            port: parsed.port || 80,
            path: parsed.pathname + parsed.search,
            method,
            headers: payload
                ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
                : {}
        }, (res) => {
            let data = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                let json = null;
                try { json = data ? JSON.parse(data) : null; } catch (e) { /* keep raw */ }
                resolve({ status: res.statusCode, body: json, raw: data });
            });
        });
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForWebDriver(timeoutMs) {
    const start = Date.now();
    const candidates = WEBDRIVER_BASE.endsWith('/wd/hub')
        ? [WEBDRIVER_BASE]
        : [WEBDRIVER_BASE, WEBDRIVER_BASE + '/wd/hub'];

    while (Date.now() - start < timeoutMs) {
        for (const base of candidates) {
            try {
                const res = await httpJson('GET', base + '/status');
                if (res.status === 200) {
                    resolvedWebDriverUrl = base;
                    return;
                }
            } catch (e) {
                // retry until container is up
            }
        }
        await sleep(500);
    }
    throw new Error('Timed out waiting for WebDriver at ' + WEBDRIVER_BASE);
}

async function createSession() {
    const chromeArgs = [
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--window-size=1120,820'
    ];

    // Try W3C first (Chrome 80, Chrome 124)
    const w3cRes = await httpJson('POST', resolvedWebDriverUrl + '/session', {
        capabilities: {
            alwaysMatch: {
                browserName: 'chrome',
                'goog:chromeOptions': { args: chromeArgs }
            }
        }
    });
    if (w3cRes.status === 200 && w3cRes.body && w3cRes.body.value && w3cRes.body.value.sessionId) {
        return { sessionId: w3cRes.body.value.sessionId, isW3C: true };
    }

    // Fall back to legacy JSON Wire Protocol (Chrome 48 / ChromeDriver 2.21)
    const jwpRes = await httpJson('POST', resolvedWebDriverUrl + '/session', {
        desiredCapabilities: {
            browserName: 'chrome',
            chromeOptions: { args: chromeArgs }
        }
    });
    const jwpId = jwpRes.body && (jwpRes.body.sessionId || (jwpRes.body.value && jwpRes.body.value.sessionId));
    if (jwpRes.status === 200 && jwpId) {
        return { sessionId: jwpId, isW3C: false };
    }

    throw new Error(
        'Failed to create WebDriver session.\n' +
        'W3C response (' + w3cRes.status + '): ' + w3cRes.raw + '\n' +
        'JWP response (' + jwpRes.status + '): ' + jwpRes.raw
    );
}

class Driver {
    constructor(sessionId, isW3C) {
        this.sessionId = sessionId;
        this.isW3C = isW3C;
        this.base = resolvedWebDriverUrl + '/session/' + sessionId;
    }

    async navigate(url) {
        const res = await httpJson('POST', this.base + '/url', { url });
        if (res.status >= 400) throw new Error('Navigate failed: ' + res.raw);
    }

    async setWindowSize(width, height) {
        if (this.isW3C) {
            await httpJson('POST', this.base + '/window/rect', { width, height });
        } else {
            await httpJson('POST', this.base + '/window/current/size', { width, height });
        }
    }

    async execute(script, args) {
        const endpoint = this.isW3C ? '/execute/sync' : '/execute';
        const res = await httpJson('POST', this.base + endpoint, { script, args: args || [] });
        if (res.status >= 400 || (res.body && typeof res.body.status === 'number' && res.body.status !== 0)) {
            throw new Error('Execute failed: ' + res.raw);
        }
        return res.body ? res.body.value : null;
    }

    async capturePngBuffer() {
        const res = await httpJson('GET', this.base + '/screenshot');
        if (res.status >= 400 || !res.body || !res.body.value) {
            throw new Error('Screenshot failed: ' + res.raw);
        }
        return Buffer.from(res.body.value, 'base64');
    }

    async quit() {
        await httpJson('DELETE', this.base).catch(() => {});
    }
}

function assert(cond, message) {
    if (!cond) {
        throw new Error('Assertion failed: ' + message);
    }
}

function compareOrSaveSnapshot(name, actualBuf) {
    const fileName = name + '.png';
    const actualOutPath = path.join(OUT_DIR, fileName);
    const baselinePath = path.join(SNAPSHOT_DIR, fileName);

    fs.writeFileSync(actualOutPath, actualBuf);

    if (UPDATE_SNAPSHOTS) {
        fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
        fs.writeFileSync(baselinePath, actualBuf);
        return { status: 'updated', file: fileName, diffRatio: 0 };
    }

    if (!fs.existsSync(baselinePath)) {
        return { status: 'no-baseline', file: fileName, diffRatio: 0 };
    }

    if (!pixelmatch || !PNG) {
        throw new Error('pixelmatch and pngjs are required for visual diffing. Run npm install.');
    }

    const expectedBuf = fs.readFileSync(baselinePath);
    const expectedPng = PNG.sync.read(expectedBuf);
    const actualPng = PNG.sync.read(actualBuf);

    if (expectedPng.width !== actualPng.width || expectedPng.height !== actualPng.height) {
        const expectedCopy = name + '.expected.png';
        fs.writeFileSync(path.join(OUT_DIR, expectedCopy), expectedBuf);
        return {
            status: 'failed',
            file: fileName,
            expectedFile: expectedCopy,
            diffFile: null,
            reason: 'Dimensions changed: expected ' + expectedPng.width + 'x' + expectedPng.height +
                ', got ' + actualPng.width + 'x' + actualPng.height
        };
    }

    const diffPng = new PNG({ width: expectedPng.width, height: expectedPng.height });
    const diffPixels = pixelmatch(
        expectedPng.data,
        actualPng.data,
        diffPng.data,
        expectedPng.width,
        expectedPng.height,
        { threshold: 0.12 }
    );
    const diffRatio = diffPixels / (expectedPng.width * expectedPng.height);

    if (diffRatio > MAX_DIFF_PIXEL_RATIO) {
        const expectedCopy = name + '.expected.png';
        const diffFile = name + '.diff.png';
        fs.writeFileSync(path.join(OUT_DIR, expectedCopy), expectedBuf);
        fs.writeFileSync(path.join(OUT_DIR, diffFile), PNG.sync.write(diffPng));
        return {
            status: 'failed',
            file: fileName,
            expectedFile: expectedCopy,
            diffFile: diffFile,
            diffRatio,
            reason: 'Pixel diff ' + (diffRatio * 100).toFixed(2) + '% exceeded limit ' + (MAX_DIFF_PIXEL_RATIO * 100).toFixed(2) + '%'
        };
    }

    return { status: 'matched', file: fileName, diffRatio };
}

const SCENARIOS = [
    { name: 'pill-dark-ipad', hash: '#style=pill&theme=dark&date=true&seconds=true&secondsMode=digital', win: [1120, 820], expectDate: 'outside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'oval-dark-ipad', hash: '#style=oval&theme=dark&date=true&seconds=true&secondsMode=digital', win: [1120, 820], expectDate: 'outside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'roman-dark-ipad', hash: '#style=roman&theme=dark&date=true&seconds=true&secondsMode=digital', win: [1120, 820], expectDate: 'outside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'ank-dark-ipad', hash: '#style=ank&theme=dark&date=true&seconds=true&secondsMode=digital', win: [1120, 820], expectDate: 'outside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'ank-light-ipad', hash: '#style=ank&theme=light&date=true&seconds=true&secondsMode=digital', win: [1120, 820], expectDate: 'outside', expectSeconds: true, expectTheme: 'light' },
    { name: 'pike-light-ipad', hash: '#style=pike&theme=light&date=true&seconds=true&secondsMode=digital', win: [1120, 820], expectDate: 'outside', expectSeconds: true, expectTheme: 'light' },
    { name: 'ank-no-date-ipad', hash: '#style=ank&theme=dark&date=false&seconds=true&secondsMode=digital', win: [1120, 820], expectDate: 'hidden', expectSeconds: true, expectTheme: 'dark' },
    { name: 'pill-no-seconds-ipad', hash: '#style=pill&theme=dark&date=true&seconds=false&secondsMode=digital', win: [1120, 820], expectDate: 'outside', expectSeconds: false, expectTheme: 'dark' },
    { name: 'ank-dark-portrait', hash: '#style=ank&theme=dark&date=true&seconds=true&secondsMode=digital', win: [460, 760], expectDate: 'outside', expectSeconds: true, expectTheme: 'dark' },
    { name: 'roman-date-inside-square', hash: '#style=roman&theme=dark&date=true&seconds=true&secondsMode=digital', win: [640, 740], expectDate: 'inside', expectSeconds: true, expectTheme: 'dark' }
];

function writeGalleryHtml(outDir, chromeLabel, items) {
    const cards = items.map((item) => {
        const badgeColor = item.status === 'failed' ? '#c62828'
            : item.status === 'matched' ? '#2e7d32'
            : item.status === 'updated' ? '#1565c0' : '#6d4c41';
        const badgeText = item.status === 'failed' ? ('DIFF FAIL: ' + item.reason)
            : item.status === 'matched' ? ('MATCH (' + (item.diffRatio * 100).toFixed(2) + '% diff)')
            : item.status === 'updated' ? 'BASELINE UPDATED' : 'NO BASELINE YET';

        let bodyHtml = '<a href="' + item.file + '"><img src="' + item.file + '" style="max-width:100%;height:auto;border:1px solid #444;display:block;"></a>';
        if (item.status === 'failed' && item.expectedFile) {
            bodyHtml =
                '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">' +
                '<div><div style="font-size:11px;color:#aaa;margin-bottom:4px;">Expected</div><a href="' + item.expectedFile + '"><img src="' + item.expectedFile + '" style="max-width:100%;border:1px solid #444;"></a></div>' +
                '<div><div style="font-size:11px;color:#aaa;margin-bottom:4px;">Actual</div><a href="' + item.file + '"><img src="' + item.file + '" style="max-width:100%;border:1px solid #444;"></a></div>' +
                (item.diffFile ? '<div><div style="font-size:11px;color:#f77;margin-bottom:4px;">Diff</div><a href="' + item.diffFile + '"><img src="' + item.diffFile + '" style="max-width:100%;border:1px solid #c62828;"></a></div>' : '') +
                '</div>';
        }

        return '<figure style="margin:0;background:#1a1a1a;padding:12px;border-radius:8px;border:1px solid ' + (item.status === 'failed' ? '#c62828' : '#333') + ';">' +
            '<figcaption style="font-size:13px;margin-bottom:8px;color:#eee;display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
            '<span>' + item.title + '</span>' +
            '<span style="font-size:11px;padding:2px 6px;border-radius:4px;background:' + badgeColor + ';">' + badgeText + '</span>' +
            '</figcaption>' + bodyHtml + '</figure>';
    }).join('\n');

    const html = '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Chrome ' + chromeLabel + ' Visual Report</title></head>' +
        '<body style="margin:0;padding:24px;background:#111;color:#fff;font-family:sans-serif;">' +
        '<h1 style="margin-top:0;">Clock Visual Regression Report — Chrome ' + chromeLabel + '</h1>' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:16px;">' + cards + '</div>' +
        '</body></html>';
    fs.writeFileSync(path.join(outDir, 'gallery.html'), html, 'utf8');
}

async function run() {
    if (!fs.existsSync(path.join(DIST, 'index.html'))) {
        throw new Error('dist/index.html not found. Run npm run build first.');
    }

    fs.mkdirSync(OUT_DIR, { recursive: true });
    const server = await startStaticServer();
    const baseUrl = 'http://' + APP_HOST + ':' + APP_PORT + '/index.html';
    const galleryItems = [];
    const visualFailures = [];

    let driver = null;
    try {
        console.log('[chrome-' + CHROME_LABEL + '] Waiting for WebDriver at ' + WEBDRIVER_BASE + ' ...');
        await waitForWebDriver(30000);
        const session = await createSession();
        console.log('[chrome-' + CHROME_LABEL + '] Session created (' + (session.isW3C ? 'W3C' : 'JWP') + ' at ' + resolvedWebDriverUrl + '): ' + session.sessionId);
        driver = new Driver(session.sessionId, session.isW3C);

        // 1. Run every deterministic (10:10:35) watch face / theme / calendar / viewport scenario
        for (const sc of SCENARIOS) {
            await driver.setWindowSize(sc.win[0], sc.win[1]);
            await driver.navigate('about:blank');
            await driver.navigate(baseUrl + sc.hash);
            await sleep(350);

            const info = await driver.execute(
                'var c = document.getElementById("theme-container");' +
                'var clk = document.getElementById("clockContainer");' +
                'var ctr = document.getElementById("center");' +
                'var clkR = clk.getBoundingClientRect();' +
                'var ctrR = ctr.getBoundingClientRect();' +
                'var cs = window.getComputedStyle;' +
                'function hand(id) {' +
                '  var el = document.getElementById(id);' +
                '  var w = document.getElementById(id + "-wrapper");' +
                '  var r = el.getBoundingClientRect();' +
                '  var ws = cs(w);' +
                '  return { id: id, w: r.width, h: r.height, disp: ws.display, tf: ws.transform || ws.webkitTransform };' +
                '}' +
                'var dd = document.getElementById("dateDisplay");' +
                'var dc = document.getElementById("dateContainer");' +
                'return {' +
                '  errors: window.__clockErrors || [],' +
                '  vw: window.innerWidth, vh: window.innerHeight,' +
                '  legends: document.querySelectorAll(".legend-arm").length,' +
                '  bg: cs(document.body).backgroundColor,' +
                '  clkW: clkR.width, clkH: clkR.height,' +
                '  dx: Math.abs((clkR.left + clkR.width / 2) - (ctrR.left + ctrR.width / 2)),' +
                '  dy: Math.abs((clkR.top + clkR.height / 2) - (ctrR.top + ctrR.height / 2)),' +
                '  hands: [hand("hour"), hand("minute"), hand("second")],' +
                '  hideDate: c.classList.contains("hide-date"),' +
                '  dateInside: c.classList.contains("date-inside"),' +
                '  dateParent: dd.parentNode ? dd.parentNode.id : "",' +
                '  dateDisp: cs(dc).display,' +
                '  dateNum: document.getElementById("dateNumber").textContent' +
                '};'
            );

            assert(info.errors.length === 0, sc.name + ': uncaught JS errors -> ' + info.errors.join('; '));
            assert(info.legends === 12, sc.name + ': expected 12 dial legends, got ' + info.legends);
            assert(Math.abs(info.clkW - info.clkH) <= 2, sc.name + ': clock not square (' + info.clkW + 'x' + info.clkH + ')');
            assert(info.dx <= 2 && info.dy <= 2, sc.name + ': center pivot drifted (dx=' + info.dx + ', dy=' + info.dy + ')');

            const expectedBg = sc.expectTheme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)';
            assert(info.bg === expectedBg, sc.name + ': expected bg ' + expectedBg + ', got ' + info.bg);

            for (const h of info.hands) {
                if (h.id === 'second' && !sc.expectSeconds) {
                    assert(h.disp === 'none', sc.name + ': expected second hand hidden');
                } else {
                    assert(h.w > 0 && h.h > 0, sc.name + ': hand ' + h.id + ' has zero size (' + h.w + 'x' + h.h + ')');
                    assert(h.tf && h.tf !== 'none', sc.name + ': hand ' + h.id + ' transform is empty/none');
                }
            }

            if (sc.expectDate === 'hidden') {
                assert(info.hideDate === true && info.dateDisp === 'none', sc.name + ': expected date hidden');
            } else if (sc.expectDate === 'inside') {
                assert(!info.hideDate && info.dateInside && info.dateParent === 'clockContainer', sc.name + ': expected date-inside mode (vw=' + info.vw + ', vh=' + info.vh + ')');
                assert(info.dateNum === '15', sc.name + ': expected frozen date 15, got ' + info.dateNum);
            } else {
                assert(!info.hideDate && !info.dateInside && info.dateParent === 'dateContainer', sc.name + ': expected external date display');
                assert(info.dateNum === '15', sc.name + ': expected frozen date 15, got ' + info.dateNum);
            }

            const pngBuf = await driver.capturePngBuffer();
            const cmp = compareOrSaveSnapshot(sc.name, pngBuf);
            galleryItems.push(Object.assign({ title: sc.name + ' (' + info.vw + 'x' + info.vh + ')' }, cmp));
            if (cmp.status === 'failed') {
                visualFailures.push(sc.name + ': ' + cmp.reason);
                console.error('  [DIFF FAIL] ' + sc.name + ' -> ' + cmp.reason);
            } else {
                console.log('  [PASS:' + cmp.status + '] ' + sc.name + ' (' + info.vw + 'x' + info.vh + ')');
            }
        }

        // 2. Test Settings modal screenshot + live preview + Cancel revert + Save to #hash
        await driver.setWindowSize(1120, 820);
        await driver.navigate('about:blank');
        await driver.navigate(baseUrl + '#style=pill&theme=dark&date=true&seconds=true&secondsMode=digital');
        await sleep(300);

        await driver.execute(
            'document.getElementById("mainContainer").click();' +
            'document.getElementById("settingsButton").click();'
        );
        await sleep(200);
        const modalOpen = await driver.execute('return !document.getElementById("settingsOverlay").classList.contains("hidden");');
        assert(modalOpen === true, 'Settings modal failed to open');

        const modalPng = await driver.capturePngBuffer();
        const modalCmp = compareOrSaveSnapshot('settings-modal-dark', modalPng);
        galleryItems.push(Object.assign({ title: 'settings-modal-dark' }, modalCmp));
        if (modalCmp.status === 'failed') {
            visualFailures.push('settings-modal-dark: ' + modalCmp.reason);
            console.error('  [DIFF FAIL] settings-modal-dark -> ' + modalCmp.reason);
        }

        const afterPreview = await driver.execute(
            'var ts = document.getElementById("themeSelect");' +
            'ts.value = "light";' +
            'var ev = document.createEvent("HTMLEvents"); ev.initEvent("change", true, false); ts.dispatchEvent(ev);' +
            'return document.getElementById("theme-container").classList.contains("theme-light");'
        );
        assert(afterPreview === true, 'Settings live theme preview failed');

        const afterCancel = await driver.execute(
            'document.getElementById("cancelButton").click();' +
            'return document.getElementById("theme-container").classList.contains("theme-dark");'
        );
        assert(afterCancel === true, 'Settings Cancel did not revert theme');

        const afterSave = await driver.execute(
            'document.getElementById("mainContainer").click();' +
            'document.getElementById("settingsButton").click();' +
            'var ss = document.getElementById("styleSelect"); ss.value = "ank";' +
            'var ts = document.getElementById("themeSelect"); ts.value = "light";' +
            'document.getElementById("saveButton").click();' +
            'return { hash: window.location.hash, search: window.location.search, isAnk: document.getElementById("theme-container").classList.contains("ank"), isLight: document.getElementById("theme-container").classList.contains("theme-light") };'
        );
        assert(afterSave.isAnk && afterSave.isLight, 'Settings Save did not apply ank + light');
        assert(afterSave.search === '' && afterSave.hash.indexOf('style=ank') !== -1 && afterSave.hash.indexOf('theme=light') !== -1,
            'Expected privacy #hash URL after Save, got search=' + afterSave.search + ' hash=' + afterSave.hash);
        console.log('  [PASS:' + modalCmp.status + '] settings-modal (open, live preview, cancel revert, save to #hash)');

        // 3. Dedicated live wall-clock ticking check (unfrozen Date)
        await driver.navigate('about:blank');
        await driver.navigate(baseUrl + '?__live=1#style=pill&theme=dark&date=true&seconds=true&secondsMode=analog');
        await sleep(300);
        const t1 = await driver.execute('var s = document.getElementById("second-wrapper").style; return s.transform || s.webkitTransform;');
        await sleep(1500);
        const t2 = await driver.execute('var s = document.getElementById("second-wrapper").style; return s.transform || s.webkitTransform;');
        assert(t1 && t2 && t1 !== t2, 'Live second hand did not tick! Before=' + t1 + ' After=' + t2);
        console.log('  [PASS] live-ticking (' + t1 + ' -> ' + t2 + ')');

        writeGalleryHtml(OUT_DIR, CHROME_LABEL, galleryItems);

        if (visualFailures.length > 0) {
            throw new Error('Visual regression(s) detected on Chrome ' + CHROME_LABEL + ':\n - ' + visualFailures.join('\n - '));
        }

        console.log('[chrome-' + CHROME_LABEL + '] ALL CHECKS PASSED (' + galleryItems.length + ' screenshots in ' + OUT_DIR + ')');
    } finally {
        if (driver) await driver.quit();
        server.close();
    }
}

run().catch((err) => {
    console.error('[chrome-' + CHROME_LABEL + '] FAILED:', err);
    process.exit(1);
});
