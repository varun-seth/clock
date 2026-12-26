'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function tryRequire(name) {
    try {
        return require(name);
    } catch (e) {
        return null;
    }
}

const FORBIDDEN_AST_TYPES = new Set([
    'ArrowFunctionExpression',
    'TemplateLiteral',
    'TaggedTemplateExpression',
    'ClassDeclaration',
    'ClassExpression',
    'AssignmentPattern',
    'SpreadElement',
    'RestElement',
    'ObjectPattern',
    'ArrayPattern',
    'ForOfStatement',
    'YieldExpression',
    'AwaitExpression',
    'ObjectMethod',
    'MethodDefinition',
    'ImportDeclaration',
    'ExportNamedDeclaration',
    'ExportDefaultDeclaration',
    'OptionalMemberExpression',
    'OptionalCallExpression',
    'ChainExpression',
    'NullishCoalescingExpression'
]);

const FORBIDDEN_GLOBALS = new Set([
    'URLSearchParams',
    'fetch',
    'Promise',
    'Symbol',
    'Proxy',
    'Reflect',
    'ResizeObserver',
    'IntersectionObserver',
    'AbortController'
]);

const FORBIDDEN_METHODS = new Set([
    'includes',
    'startsWith',
    'endsWith',
    'padStart',
    'padEnd',
    'replaceAll',
    'flat',
    'flatMap',
    'find',
    'findIndex',
    'fromEntries',
    'entries',
    'values',
    'assign'
]);

function parseAndAuditJs(code, label) {
    const errors = [];
    const acorn = tryRequire('acorn');
    const babelParser = tryRequire('@babel/parser');

    let ast;
    if (acorn) {
        try {
            ast = acorn.parse(code, { ecmaVersion: 5, sourceType: 'script', locations: true });
        } catch (err) {
            errors.push(label + ': Not valid ES5 syntax -> ' + err.message);
            return errors;
        }
    } else if (babelParser) {
        try {
            ast = babelParser.parse(code, { sourceType: 'script' });
        } catch (err) {
            errors.push(label + ': JS parse error -> ' + err.message);
            return errors;
        }
    } else {
        throw new Error('Neither acorn nor @babel/parser is installed. Run npm install first.');
    }

    function walk(node) {
        if (!node || typeof node !== 'object') return;
        const line = node.loc && node.loc.start ? ' (line ' + node.loc.start.line + ')' : '';

        if (FORBIDDEN_AST_TYPES.has(node.type)) {
            errors.push(label + ': ES6+ syntax ' + node.type + line);
        }
        if (node.type === 'VariableDeclaration' && node.kind !== 'var') {
            errors.push(label + ': Non-var declaration "' + node.kind + '"' + line);
        }
        if ((node.type === 'ObjectProperty' || node.type === 'Property') && (node.shorthand || node.computed)) {
            errors.push(label + ': ES6 object property shorthand/computed' + line);
        }
        if (node.type === 'Identifier' && FORBIDDEN_GLOBALS.has(node.name)) {
            errors.push(label + ': Unsupported iOS 9 global "' + node.name + '"' + line);
        }
        if (
            node.type === 'MemberExpression' &&
            !node.computed &&
            node.property &&
            FORBIDDEN_METHODS.has(node.property.name)
        ) {
            errors.push(label + ': Unsupported iOS 9 method ".' + node.property.name + '"' + line);
        }

        for (const key of Object.keys(node)) {
            const val = node[key];
            if (Array.isArray(val)) {
                for (const item of val) walk(item);
            } else if (val && typeof val.type === 'string') {
                walk(val);
            }
        }
    }

    walk(ast);
    return errors;
}

// Unsupported in iOS 9 / Chrome 48 and NOT compiled away by PostCSS
const ALWAYS_FORBIDDEN_CSS = [
    [/(?<![a-zA-Z0-9_-])(min|max|clamp)\s*\(/g, 'CSS math min()/max()/clamp()'],
    [/\bcq(min|max|w|h|i|b)\b/g, 'CSS container query unit'],
    [/container-(type|name)\s*:/g, 'CSS container query property'],
    [/color-mix\s*\(/g, 'CSS color-mix()'],
    [/(?<![a-zA-Z0-9_-])gap\s*:/g, 'CSS flex/grid gap'],
    [/display\s*:\s*grid\b/g, 'CSS Grid'],
    [/place-items\s*:/g, 'CSS place-items'],
    [/:focus-visible\b/g, 'CSS :focus-visible'],
    [/::backdrop\b/g, 'CSS ::backdrop']
];

// Allowed in clean source CSS, but MUST be compiled away in dist/
const DIST_ONLY_FORBIDDEN_CSS = [
    [/\bvar\s*\(/g, 'uncompiled CSS var()'],
    [/--[a-zA-Z0-9_-]+\s*:/g, 'uncompiled CSS custom property']
];

function auditCss(css, label, strictDist) {
    const errors = [];
    const stripped = css
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/url\(["']?data:image\/svg\+xml[^)]*\)/gi, 'url(svg)');

    const rules = strictDist
        ? ALWAYS_FORBIDDEN_CSS.concat(DIST_ONLY_FORBIDDEN_CSS)
        : ALWAYS_FORBIDDEN_CSS;

    for (const [regex, desc] of rules) {
        regex.lastIndex = 0;
        const matches = stripped.match(regex);
        if (matches) {
            errors.push(label + ': Found unsupported iOS 9 CSS feature (' + desc + ', ' + matches.length + 'x)');
        }
    }

    if (strictDist) {
        const unprefixedClip = (stripped.match(/(?<![a-zA-Z-])clip-path\s*:/g) || []).length;
        const webkitClip = (stripped.match(/-webkit-clip-path\s*:/g) || []).length;
        if (unprefixedClip > webkitClip) {
            errors.push(label + ': Found clip-path without matching -webkit-clip-path');
        }

        const unprefixedFilter = (stripped.match(/(?<![a-zA-Z-])filter\s*:/g) || []).length;
        const webkitFilter = (stripped.match(/-webkit-filter\s*:/g) || []).length;
        if (unprefixedFilter > webkitFilter) {
            errors.push(label + ': Found filter without matching -webkit-filter');
        }
    }

    return errors;
}

function auditHtml(html, label) {
    const errors = [];
    if (/<dialog[\s>]/i.test(html)) {
        errors.push(label + ': Found <dialog> element (unsupported in iOS 9)');
    }
    if (/<(script|link)[^>]+(src|href)=["']https?:\/\//i.test(html)) {
        errors.push(label + ': Found external CDN script/stylesheet URL');
    }
    return errors;
}

function main() {
    const errors = [];

    // 1. Audit clean source files
    const sourceHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    errors.push.apply(errors, auditHtml(sourceHtml, 'index.html'));

    const sourceJs = fs.readFileSync(path.join(ROOT, 'script.js'), 'utf8');
    errors.push.apply(errors, parseAndAuditJs(sourceJs, 'script.js'));

    const cssFiles = fs.readdirSync(ROOT).filter(function (f) {
        return /^style.*\.css$/.test(f);
    });
    for (const cssFile of cssFiles) {
        const css = fs.readFileSync(path.join(ROOT, cssFile), 'utf8');
        errors.push.apply(errors, auditCss(css, cssFile, false));
    }

    // 2. Strictly audit compiled dist/index.html (must exist after build)
    const distHtmlPath = path.join(ROOT, 'dist', 'index.html');
    if (!fs.existsSync(distHtmlPath)) {
        errors.push('dist/index.html does not exist — run "npm run build" before "npm run check:ios9".');
    } else {
        const distHtml = fs.readFileSync(distHtmlPath, 'utf8');
        errors.push.apply(errors, auditHtml(distHtml, 'dist/index.html'));

        const styleMatch = distHtml.match(/<style[^>]*>([\s\S]*?)<\/style>/i);
        if (!styleMatch) {
            errors.push('dist/index.html: Missing inlined <style> block');
        } else {
            errors.push.apply(errors, auditCss(styleMatch[1], 'dist/index.html <style>', true));
        }

        const scriptMatch = distHtml.match(/<script[^>]*>([\s\S]*?)<\/script>/i);
        if (!scriptMatch) {
            errors.push('dist/index.html: Missing inlined <script> block');
        } else {
            errors.push.apply(errors, parseAndAuditJs(scriptMatch[1], 'dist/index.html <script>'));
        }
    }

    if (errors.length > 0) {
        console.error('iOS 9 Compatibility Gate FAILED:\n - ' + errors.join('\n - '));
        process.exit(1);
    }

    console.log('iOS 9 Compatibility Gate PASSED (source + compiled dist/index.html: strict ES5, zero var(), full -webkit- prefixes, zero unsupported CSS/HTML).');
}

main();
