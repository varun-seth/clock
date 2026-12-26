'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const TARGET_BROWSERS = ['iOS >= 9', 'Chrome >= 48'];

function tryRequire(name) {
    try {
        return require(name);
    } catch (e) {
        return null;
    }
}

function copyRecursive(src, dest) {
    const stat = fs.statSync(src);
    if (stat.isDirectory()) {
        fs.mkdirSync(dest, { recursive: true });
        for (const entry of fs.readdirSync(src)) {
            if (entry === '.DS_Store') continue;
            copyRecursive(path.join(src, entry), path.join(dest, entry));
        }
    } else {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
    }
}

function splitTopLevelSelectors(selectorText) {
    const parts = [];
    let current = '';
    let depth = 0;
    for (let i = 0; i < selectorText.length; i++) {
        const ch = selectorText[i];
        if (ch === '(' || ch === '[') depth++;
        else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
        if (ch === ',' && depth === 0) {
            if (current.trim()) parts.push(current.trim());
            current = '';
        } else {
            current += ch;
        }
    }
    if (current.trim()) parts.push(current.trim());
    return parts;
}

function scopeSingleSelectorToLight(selector, faceClasses) {
    const s = selector.trim();
    if (/^html($|[.:#\s\[])/.test(s)) {
        return s.replace(/^html/, 'html.theme-light');
    }
    if (/^body($|[.:#\s\[])/.test(s)) {
        return s.replace(/^body/, 'body.theme-light');
    }
    if (/^#theme-container($|[.:#\s\[])/.test(s)) {
        return s.replace(/^#theme-container/, '#theme-container.theme-light');
    }
    for (const face of faceClasses) {
        const prefix = '.' + face;
        if (s === prefix || (s.startsWith(prefix) && /^[\s.:#\[]/.test(s.slice(prefix.length)))) {
            return '.theme-light' + s;
        }
    }
    return '.theme-light ' + s;
}

function scopeSelectorToLight(selectorText, faceClasses) {
    return splitTopLevelSelectors(selectorText)
        .map(function (part) {
            return scopeSingleSelectorToLight(part, faceClasses);
        })
        .join(', ');
}

function resolveVars(value, varMap) {
    let out = value;
    for (let pass = 0; pass < 4 && out.indexOf('var(') !== -1; pass++) {
        out = out.replace(/var\(\s*(--[a-zA-Z0-9_-]+)\s*\)/g, function (_, name) {
            if (!Object.prototype.hasOwnProperty.call(varMap, name)) {
                throw new Error('Unknown CSS variable in source CSS: ' + name);
            }
            return varMap[name];
        });
    }
    return out;
}

/**
 * PostCSS plugin: compiles :root / .theme-light custom properties into
 * static dark values + automatic .theme-light overrides so dist/ has
 * zero CSS variables (native iOS 9.0 & Chrome 48 compatibility).
 */
function createThemeVarsPlugin(faceClasses) {
    return {
        postcssPlugin: 'compile-static-theme-vars',
        Once(root, helpers) {
            const darkVars = {};
            const lightVars = {};
            const varDeclRules = [];

            root.walkRules(function (rule) {
                const sel = rule.selector.trim();
                const isRoot = sel === ':root';
                const isLightPalette = /(?:^|,)\s*(?:html|#theme-container)\.theme-light\s*(?:,|$)/.test(sel);
                if (!isRoot && !isLightPalette) return;

                let hasCustomProps = false;
                let hasNonCustomProps = false;
                rule.walkDecls(function (decl) {
                    if (decl.prop.startsWith('--')) {
                        hasCustomProps = true;
                        if (isRoot) darkVars[decl.prop] = decl.value.trim();
                        if (isLightPalette) lightVars[decl.prop] = decl.value.trim();
                    } else {
                        hasNonCustomProps = true;
                    }
                });

                if (hasCustomProps && !hasNonCustomProps) {
                    varDeclRules.push(rule);
                } else if (hasCustomProps) {
                    rule.walkDecls(function (decl) {
                        if (decl.prop.startsWith('--')) decl.remove();
                    });
                }
            });

            // Light palette inherits any unchanged variables from dark palette
            for (const key of Object.keys(darkVars)) {
                if (!Object.prototype.hasOwnProperty.call(lightVars, key)) {
                    lightVars[key] = darkVars[key];
                }
            }

            for (const r of varDeclRules) {
                r.remove();
            }

            const rules = [];
            root.walkRules(function (rule) {
                rules.push(rule);
            });

            for (const rule of rules) {
                const lightDecls = [];
                rule.walkDecls(function (decl) {
                    if (decl.value.indexOf('var(') === -1) return;
                    const darkVal = resolveVars(decl.value, darkVars);
                    const lightVal = resolveVars(decl.value, lightVars);
                    decl.value = darkVal;
                    if (lightVal !== darkVal) {
                        lightDecls.push({ prop: decl.prop, value: lightVal, important: decl.important });
                    }
                });

                if (lightDecls.length > 0) {
                    const lightRule = new helpers.Rule({
                        selector: scopeSelectorToLight(rule.selector, faceClasses)
                    });
                    for (const item of lightDecls) {
                        lightRule.append(new helpers.Declaration(item));
                    }
                    rule.after(lightRule);
                }
            }
        }
    };
}

/**
 * Fallback CSS compiler used ONLY when postcss/autoprefixer are not yet installed
 * locally (e.g. before running npm install). Handles our theme vars + essential
 * iOS 9 / Chrome 48 -webkit- prefixes cleanly.
 */
function fallbackCompileCss(css, faceClasses) {
    const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const darkVars = {};
    const lightVars = {};

    function parseDecls(block) {
        const decls = [];
        let cur = '';
        let depth = 0;
        let quote = '';
        for (let i = 0; i < block.length; i++) {
            const ch = block[i];
            if (quote) {
                cur += ch;
                if (ch === quote && block[i - 1] !== '\\') quote = '';
                continue;
            }
            if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
            if (ch === '(') depth++;
            else if (ch === ')') depth = Math.max(0, depth - 1);
            if (ch === ';' && depth === 0) {
                if (cur.trim()) decls.push(cur.trim());
                cur = '';
            } else {
                cur += ch;
            }
        }
        if (cur.trim()) decls.push(cur.trim());
        return decls.map(function (entry) {
            const colon = entry.indexOf(':');
            if (colon === -1) return null;
            return { prop: entry.slice(0, colon).trim(), value: entry.slice(colon + 1).trim() };
        }).filter(Boolean);
    }

    function prefixDecl(prop, value) {
        const out = [];
        if (prop === 'display' && value === 'flex') {
            out.push('display:-webkit-flex', 'display:flex');
        } else if (prop === 'flex-direction' || prop === 'flex-shrink' || prop === 'align-items' || prop === 'justify-content' || prop === 'align-self' || prop === 'transform' || prop === 'transform-origin' || prop === 'clip-path' || prop === 'filter' || prop === 'user-select' || prop === 'appearance') {
            out.push('-webkit-' + prop + ':' + value, prop + ':' + value);
        } else if (prop === 'transition') {
            const webkitVal = value.replace(/\btransform\b/g, '-webkit-transform');
            out.push('-webkit-transition:' + webkitVal, 'transition:' + value);
        } else if (prop === 'background-image' && value.indexOf('linear-gradient(to right,') !== -1) {
            const webkitGrad = value.replace('linear-gradient(to right,', '-webkit-linear-gradient(left,');
            out.push('background-image:' + webkitGrad, 'background-image:' + value);
        } else {
            out.push(prop + ':' + value);
        }
        return out;
    }

    // Collect palette blocks first
    const paletteRegex = /(:root|(?:html\.theme-light\s*,\s*)?#theme-container\.theme-light)\s*\{([^}]*)\}/g;
    let m;
    while ((m = paletteRegex.exec(clean)) !== null) {
        const isRoot = m[1].trim() === ':root';
        for (const d of parseDecls(m[2])) {
            if (d.prop.startsWith('--')) {
                if (isRoot) darkVars[d.prop] = d.value;
                else lightVars[d.prop] = d.value;
            }
        }
    }
    for (const k of Object.keys(darkVars)) {
        if (!Object.prototype.hasOwnProperty.call(lightVars, k)) lightVars[k] = darkVars[k];
    }

    const withoutPalettes = clean.replace(paletteRegex, '');

    function processRules(chunk) {
        let out = '';
        let i = 0;
        while (i < chunk.length) {
            const open = chunk.indexOf('{', i);
            if (open === -1) break;
            const header = chunk.slice(i, open).trim();
            let depth = 1;
            let j = open + 1;
            let quote = '';
            while (j < chunk.length && depth > 0) {
                const ch = chunk[j];
                if (quote) {
                    if (ch === quote && chunk[j - 1] !== '\\') quote = '';
                } else if (ch === '"' || ch === "'") {
                    quote = ch;
                } else if (ch === '{') {
                    depth++;
                } else if (ch === '}') {
                    depth--;
                }
                j++;
            }
            const body = chunk.slice(open + 1, j - 1);
            i = j;

            if (header.startsWith('@media')) {
                out += header + '{' + processRules(body) + '}';
                continue;
            }

            const decls = parseDecls(body);
            const darkLines = [];
            const lightLines = [];
            for (const d of decls) {
                if (d.value.indexOf('var(') !== -1) {
                    const dv = resolveVars(d.value, darkVars);
                    const lv = resolveVars(d.value, lightVars);
                    darkLines.push.apply(darkLines, prefixDecl(d.prop, dv));
                    if (lv !== dv) {
                        lightLines.push.apply(lightLines, prefixDecl(d.prop, lv));
                    }
                } else {
                    darkLines.push.apply(darkLines, prefixDecl(d.prop, d.value));
                }
            }
            if (darkLines.length) {
                out += header.replace(/\s+/g, ' ') + '{' + darkLines.join(';') + '}';
            }
            if (lightLines.length) {
                out += scopeSelectorToLight(header, faceClasses) + '{' + lightLines.join(';') + '}';
            }
        }
        return out;
    }

    return processRules(withoutPalettes);
}

async function compileAndMinifyCss(css, faceClasses) {
    const postcss = tryRequire('postcss');
    const autoprefixer = tryRequire('autoprefixer');
    const CleanCSS = tryRequire('clean-css');

    let compiled;
    if (postcss && autoprefixer) {
        const result = await postcss([
            createThemeVarsPlugin(faceClasses),
            autoprefixer({ overrideBrowserslist: TARGET_BROWSERS })
        ]).process(css, { from: undefined });
        compiled = result.css;
    } else {
        console.warn('[build] postcss/autoprefixer not installed; using built-in iOS 9 CSS fallback (run npm install for full PostCSS/Autoprefixer).');
        compiled = fallbackCompileCss(css, faceClasses);
    }

    if (CleanCSS) {
        const minResult = new CleanCSS({
            level: 1,
            compatibility: {
                properties: {
                    iePrefixHack: false,
                    ieSuffixHack: false,
                    merging: false
                }
            }
        }).minify(compiled);
        if (minResult.errors && minResult.errors.length) {
            throw new Error('CSS minify errors:\n' + minResult.errors.join('\n'));
        }
        return minResult.styles;
    }

    return compiled;
}

async function minifyJs(js) {
    const terser = tryRequire('terser');
    if (terser) {
        const result = await terser.minify(js, {
            ecma: 5,
            safari10: true,
            compress: {
                ecma: 5,
                passes: 2
            },
            mangle: {
                safari10: true
            },
            format: {
                ecma: 5,
                comments: false
            }
        });
        if (!result || typeof result.code !== 'string') {
            throw new Error('Terser failed to produce minified output.');
        }
        return result.code;
    }
    console.warn('[build] terser not installed; skipping JS minification (run npm install for full minification).');
    return js.trim();
}

async function minifyHtml(html) {
    const htmlMinifier = tryRequire('html-minifier-terser');
    if (htmlMinifier) {
        return htmlMinifier.minify(html, {
            collapseWhitespace: true,
            removeComments: true,
            removeRedundantAttributes: false,
            removeScriptTypeAttributes: false,
            removeStyleLinkTypeAttributes: false,
            minifyCSS: false,
            minifyJS: false
        });
    }
    return html;
}

async function build() {
    fs.rmSync(DIST, { recursive: true, force: true });
    fs.mkdirSync(DIST, { recursive: true });

    const htmlPath = path.join(ROOT, 'index.html');
    const htmlSource = fs.readFileSync(htmlPath, 'utf8');

    const stylesheetRegex = /<link\s+[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>\s*/gi;
    const stylesheetFiles = [];
    let match;
    while ((match = stylesheetRegex.exec(htmlSource)) !== null) {
        stylesheetFiles.push(match[1]);
    }
    if (stylesheetFiles.length === 0) {
        throw new Error('No stylesheets found in index.html');
    }

    // Automatically discover watch face root classes from style-<name>.css filenames
    const faceClasses = [];
    for (const relPath of stylesheetFiles) {
        const faceMatch = path.basename(relPath).match(/^style-([a-z0-9_-]+)\.css$/i);
        if (faceMatch) {
            faceClasses.push(faceMatch[1]);
        }
    }

    let rawTotalBytes = Buffer.byteLength(htmlSource, 'utf8');
    const cssParts = [];
    for (const relPath of stylesheetFiles) {
        const fullPath = path.join(ROOT, relPath);
        const content = fs.readFileSync(fullPath, 'utf8');
        rawTotalBytes += Buffer.byteLength(content, 'utf8');
        cssParts.push(content);
    }

    const scriptPath = path.join(ROOT, 'script.js');
    const jsSource = fs.readFileSync(scriptPath, 'utf8');
    rawTotalBytes += Buffer.byteLength(jsSource, 'utf8');

    const [compiledCss, minifiedJs] = await Promise.all([
        compileAndMinifyCss(cssParts.join('\n'), faceClasses),
        minifyJs(jsSource)
    ]);

    let firstStyleReplaced = false;
    let builtHtml = htmlSource.replace(stylesheetRegex, function () {
        if (!firstStyleReplaced) {
            firstStyleReplaced = true;
            return '<style>' + compiledCss + '</style>\n';
        }
        return '';
    });

    const scriptTagRegex = /<script\s+src=["']script\.js["']\s*><\/script>/i;
    if (!scriptTagRegex.test(builtHtml)) {
        throw new Error('Could not find <script src="script.js"></script> in index.html');
    }
    builtHtml = builtHtml.replace(scriptTagRegex, function () {
        return '<script>' + minifiedJs + '</script>';
    });

    builtHtml = await minifyHtml(builtHtml);

    fs.writeFileSync(path.join(DIST, 'index.html'), builtHtml, 'utf8');

    for (const staticEntry of ['manifest.webmanifest', 'logo.svg', 'assets']) {
        const src = path.join(ROOT, staticEntry);
        if (fs.existsSync(src)) {
            copyRecursive(src, path.join(DIST, staticEntry));
        }
    }

    const distBytes = Buffer.byteLength(builtHtml, 'utf8');
    const gzipBytes = zlib.gzipSync(Buffer.from(builtHtml, 'utf8'), { level: 9 }).length;

    console.log('Built dist/index.html (compiled for ' + TARGET_BROWSERS.join(', ') + '):');
    console.log('  Watch faces compiled:             ' + faceClasses.join(', '));
    console.log('  Source total (HTML + 6 CSS + JS): ' + (rawTotalBytes / 1024).toFixed(2) + ' KB (' + (stylesheetFiles.length + 2) + ' files)');
    console.log('  Built dist/index.html:            ' + (distBytes / 1024).toFixed(2) + ' KB (1 file)');
    console.log('  Gzipped over the wire:            ' + (gzipBytes / 1024).toFixed(2) + ' KB');
}

build().catch(function (err) {
    console.error('[build] Failed:', err);
    process.exit(1);
});
