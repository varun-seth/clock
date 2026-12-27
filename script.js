(function () {
    'use strict';

    var STYLES = [
        'pill',
        'oval',
        'roman',
        'ank',
        'pike'
    ];
    var THEMES = ['system', 'light', 'dark'];
    var SECONDS_MODES = ['digital', 'analog', 'smooth'];
    var DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var DAYS_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

    var container = document.getElementById('theme-container');
    var mainContainer = document.getElementById('mainContainer');
    var clockContainer = document.getElementById('clockContainer');
    var dial = document.getElementById('dial');
    var hourWrapper = document.getElementById('hour-wrapper');
    var minuteWrapper = document.getElementById('minute-wrapper');
    var secondWrapper = document.getElementById('second-wrapper');
    var dateContainer = document.getElementById('dateContainer');
    var dateDisplay = document.getElementById('dateDisplay');
    var dateLabels = document.getElementById('dateLabels');
    var dateDay = document.getElementById('dateDay');
    var dateMonth = document.getElementById('dateMonth');
    var dateNumber = document.getElementById('dateNumber');

    var settingsButton = document.getElementById('settingsButton');
    var settingsOverlay = document.getElementById('settingsOverlay');
    var settingsForm = document.getElementById('settingsForm');
    var styleSelect = document.getElementById('styleSelect');
    var themeSelect = document.getElementById('themeSelect');
    var secondsCheckbox = document.getElementById('secondsCheckbox');
    var secondsModeContainer = document.getElementById('secondsModeContainer');
    var secondsModeSelect = document.getElementById('secondsModeSelect');
    var dateCheckbox = document.getElementById('dateCheckbox');
    var dateFormatContainer = document.getElementById('dateFormatContainer');
    var dateFullCheckbox = document.getElementById('dateFullCheckbox');
    var saveButton = document.getElementById('saveButton');
    var cancelButton = document.getElementById('cancelButton');

    var lastSecondRotation = 0;
    var rotationOffset = 0;
    var clockTimer = null;
    var cursorTimeout = null;
    var hideSettingsTimer = null;

    var activeTheme = 'dark';
    var activeSecondsMode = 'analog';
    var activeDateFull = false;
    var lastRenderedDateKey = '';

    var previousStyle = null;
    var previousTheme = null;
    var previousSeconds = null;
    var previousSecondsMode = null;
    var previousDate = null;
    var previousDateFull = null;
    var isSettingsOpen = false;

    var systemLightQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

    function safeGetStorage(key) {
        try {
            return window.localStorage.getItem(key);
        } catch (e) {
            return null;
        }
    }

    function safeSetStorage(key, value) {
        try {
            window.localStorage.setItem(key, String(value));
        } catch (e) {
            // Ignore storage errors (e.g. iOS Private Browsing)
        }
    }

    function parseParamString(raw) {
        var params = {};
        if (!raw) {
            return params;
        }
        var str = raw;
        if (str.charAt(0) === '#') {
            str = str.slice(1);
        }
        if (str.charAt(0) === '/') {
            str = str.slice(1);
        }
        if (str.charAt(0) === '?') {
            str = str.slice(1);
        }
        if (!str) {
            return params;
        }
        var pairs = str.split('&');
        for (var i = 0; i < pairs.length; i++) {
            if (!pairs[i]) {
                continue;
            }
            var eqIdx = pairs[i].indexOf('=');
            var rawKey = eqIdx === -1 ? pairs[i] : pairs[i].slice(0, eqIdx);
            var rawVal = eqIdx === -1 ? '' : pairs[i].slice(eqIdx + 1);
            try {
                var key = decodeURIComponent(rawKey.replace(/\+/g, ' '));
                var val = decodeURIComponent(rawVal.replace(/\+/g, ' '));
                params[key] = val;
            } catch (e) {
                // Ignore malformed query component
            }
        }
        return params;
    }

    function getCurrentUrlParams() {
        var searchParams = parseParamString(window.location.search);
        var hashParams = parseParamString(window.location.hash);
        var merged = {};
        var key;
        for (key in searchParams) {
            if (Object.prototype.hasOwnProperty.call(searchParams, key)) {
                merged[key] = searchParams[key];
            }
        }
        for (key in hashParams) {
            if (Object.prototype.hasOwnProperty.call(hashParams, key)) {
                merged[key] = hashParams[key];
            }
        }
        return merged;
    }

    function getQueryParam(name) {
        var params = getCurrentUrlParams();
        return Object.prototype.hasOwnProperty.call(params, name) ? params[name] : null;
    }

    function updateUrlParameters(updates) {
        var params = getCurrentUrlParams();
        var key;
        for (key in updates) {
            if (Object.prototype.hasOwnProperty.call(updates, key)) {
                params[key] = String(updates[key]);
            }
        }
        var parts = [];
        for (key in params) {
            if (Object.prototype.hasOwnProperty.call(params, key)) {
                parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(params[key]));
            }
        }
        var nextHash = parts.length ? '#' + parts.join('&') : '';
        var nextUrl = window.location.pathname + nextHash;
        try {
            if (window.history && window.history.pushState) {
                window.history.pushState({}, '', nextUrl);
                return;
            }
        } catch (e) {
            // Fall back to location.hash on file:// origins
        }
        window.location.hash = nextHash;
    }

    function updateUrlParameter(name, value) {
        var update = {};
        update[name] = value;
        updateUrlParameters(update);
    }

    function setTransform(element, value) {
        if (!element) {
            return;
        }
        element.style.webkitTransform = value;
        element.style.transform = value;
    }

    function removeClasses(element, classNames) {
        if (!element) {
            return;
        }
        for (var i = 0; i < classNames.length; i++) {
            element.classList.remove(classNames[i]);
        }
    }

    function buildDial() {
        if (!dial) {
            return;
        }
        dial.innerHTML = '';
        for (var i = 1; i <= 12; i++) {
            var arm = document.createElement('div');
            arm.className = 'legend-arm';
            setTransform(arm, 'rotate(' + (i * 30) + 'deg)');

            var legendContainer = document.createElement('div');
            legendContainer.className = 'legendsContainer';

            var legend = document.createElement('div');
            legend.className = 'legends';

            legendContainer.appendChild(legend);
            arm.appendChild(legendContainer);
            dial.appendChild(arm);
        }
    }

    function getStyleFromUrlOrDefault() {
        var style = getQueryParam('style');
        if (!style) {
            style = safeGetStorage('style') || STYLES[0];
        }
        if (STYLES.indexOf(style) === -1) {
            style = STYLES[0];
        }
        return style;
    }

    function getThemeFromUrlOrDefault() {
        var theme = getQueryParam('theme');
        if (!theme) {
            theme = safeGetStorage('theme') || 'dark';
        }
        if (THEMES.indexOf(theme) === -1) {
            theme = 'dark';
        }
        return theme;
    }

    function getSecondsFromUrlOrDefault() {
        var seconds = getQueryParam('seconds');
        if (seconds === null) {
            seconds = safeGetStorage('seconds');
            if (seconds === null) {
                seconds = 'true';
            }
        }
        return seconds === 'true';
    }

    function getSecondsModeFromUrlOrDefault() {
        var mode = getQueryParam('secondsMode');
        if (!mode) {
            mode = safeGetStorage('secondsMode') || 'analog';
        }
        if (SECONDS_MODES.indexOf(mode) === -1) {
            mode = 'analog';
        }
        return mode;
    }

    function getDateFromUrlOrDefault() {
        var showDate = getQueryParam('date');
        if (showDate === null) {
            showDate = safeGetStorage('date');
            if (showDate === null) {
                showDate = 'true';
            }
        }
        return showDate === 'true';
    }

    function getDateFullFromUrlOrDefault() {
        var dateFull = getQueryParam('dateFull');
        if (dateFull === null) {
            dateFull = safeGetStorage('dateFull');
            if (dateFull === null) {
                dateFull = 'false';
            }
        }
        return dateFull === 'true';
    }

    function syncResolvedTheme(themeName) {
        var isLight = themeName === 'light' || (themeName === 'system' && systemLightQuery && systemLightQuery.matches);
        if (isLight) {
            document.documentElement.classList.add('theme-light');
            container.classList.add('theme-light');
            container.classList.remove('theme-dark');
        } else {
            document.documentElement.classList.remove('theme-light');
            container.classList.remove('theme-light');
            container.classList.add('theme-dark');
        }
    }

    function applyStyle(styleName, persist, preventPush) {
        document.title = 'Clock - ' + styleName + ' style';
        if (container) {
            removeClasses(container, STYLES);
            container.classList.add(styleName);
        }
        if (persist) {
            safeSetStorage('style', styleName);
        }
        if (!preventPush) {
            updateUrlParameter('style', styleName);
        }
    }

    function applyTheme(themeName, persist, preventPush) {
        activeTheme = themeName;
        syncResolvedTheme(themeName);
        if (persist) {
            safeSetStorage('theme', themeName);
        }
        if (!preventPush) {
            updateUrlParameter('theme', themeName);
        }
    }

    function applySeconds(show, persist, preventPush) {
        if (!container) {
            return;
        }
        if (show) {
            container.classList.remove('hide-seconds');
        } else {
            container.classList.add('hide-seconds');
        }
        if (persist) {
            safeSetStorage('seconds', show);
        }
        if (!preventPush) {
            updateUrlParameter('seconds', show);
        }
    }

    function applySecondsMode(mode, persist, preventPush) {
        if (!container) {
            return;
        }
        activeSecondsMode = mode;
        removeClasses(container, ['seconds-mode-digital', 'seconds-mode-analog', 'seconds-mode-smooth']);
        container.classList.add('seconds-mode-' + mode);
        if (persist) {
            safeSetStorage('secondsMode', mode);
        }
        if (!preventPush) {
            updateUrlParameter('secondsMode', mode);
        }
    }

    function applyDate(show, persist, preventPush) {
        if (!container) {
            return;
        }
        if (show) {
            container.classList.remove('hide-date');
        } else {
            container.classList.add('hide-date');
        }
        if (persist) {
            safeSetStorage('date', show);
        }
        if (!preventPush) {
            updateUrlParameter('date', show);
        }
        updateLayout();
    }

    function applyDateFull(useFull, persist, preventPush) {
        activeDateFull = Boolean(useFull);
        if (persist) {
            safeSetStorage('dateFull', activeDateFull);
        }
        if (!preventPush) {
            updateUrlParameter('dateFull', activeDateFull);
        }
        updateLayout();
    }

    function updateDate(force) {
        var date = new Date();
        var dayIndex = date.getDay();
        var monthIndex = date.getMonth();
        var num = date.getDate();
        var isInside = Boolean(container && container.classList.contains('date-inside'));
        var useFull = !isInside && activeDateFull;
        var dateKey = dayIndex + '|' + monthIndex + '|' + num + '|' + (isInside ? 'in' : (useFull ? 'full' : 'short'));

        if (!force && dateKey === lastRenderedDateKey) {
            return;
        }
        lastRenderedDateKey = dateKey;

        if (dateDay) {
            dateDay.textContent = useFull ? DAYS_FULL[dayIndex] : DAYS_SHORT[dayIndex];
        }
        if (dateNumber) {
            dateNumber.textContent = String(num);
        }
        if (dateMonth) {
            dateMonth.textContent = isInside ? '' : (useFull ? MONTHS_FULL[monthIndex] : MONTHS_SHORT[monthIndex]);
        }
    }

    function clearDateInlineStyles() {
        if (dateContainer) {
            dateContainer.style.width = '';
            dateContainer.style.height = '';
            dateContainer.style.marginTop = '';
        }
        if (dateDisplay) {
            dateDisplay.style.padding = '';
        }
        if (dateLabels) {
            dateLabels.style.marginLeft = '';
            dateLabels.style.marginBottom = '';
        }
        if (dateDay) {
            dateDay.style.fontSize = '';
        }
        if (dateMonth) {
            dateMonth.style.fontSize = '';
        }
        if (dateNumber) {
            dateNumber.style.fontSize = '';
            dateNumber.style.margin = '';
        }
    }

    function updateLayout() {
        if (!container || !clockContainer) {
            return;
        }

        var vw = window.innerWidth || document.documentElement.clientWidth || 320;
        var vh = window.innerHeight || document.documentElement.clientHeight || 320;
        var isLandscape = vw > vh;
        var minDimension = Math.min(vw, vh);
        var vmin = minDimension / 100;

        if (mainContainer) {
            if (isLandscape) {
                mainContainer.classList.add('layout-landscape');
                mainContainer.classList.remove('layout-portrait');
            } else {
                mainContainer.classList.add('layout-portrait');
                mainContainer.classList.remove('layout-landscape');
            }
        }

        clockContainer.style.width = minDimension + 'px';
        clockContainer.style.height = minDimension + 'px';
        clockContainer.style.fontSize = (minDimension / 10) + 'px';

        if (container.classList.contains('hide-date')) {
            removeClasses(container, ['date-inside', 'date-strip-horizontal', 'date-strip-vertical', 'date-block-inline-labels']);
            clearDateInlineStyles();
            if (dateDisplay && dateContainer && dateDisplay.parentNode !== dateContainer) {
                dateContainer.appendChild(dateDisplay);
            }
            return;
        }

        var availableSpace = isLandscape ? (vw - minDimension) : (vh - minDimension);
        var minDateSize = minDimension * 0.20;

        if (availableSpace < minDateSize) {
            removeClasses(container, ['date-strip-horizontal', 'date-strip-vertical', 'date-block-inline-labels']);
            container.classList.add('date-inside');
            clearDateInlineStyles();
            if (dateDisplay && dateDisplay.parentNode !== clockContainer) {
                clockContainer.appendChild(dateDisplay);
            }
        } else {
            container.classList.remove('date-inside');
            if (dateDisplay && dateContainer && dateDisplay.parentNode !== dateContainer) {
                dateContainer.appendChild(dateDisplay);
            }

            var stripRatio = minDimension / availableSpace;
            var isHorizontalStrip = !isLandscape && stripRatio >= 1.75;
            var isVerticalStrip = isLandscape && stripRatio >= 1.75;
            // Short 3-letter names (Mon / Jan) are much narrower than full names (Wednesday / September),
            // so their font scales up cleanly to look bolder and taller beside the hero date number.
            var labelWidthDivisor = activeDateFull ? 5.4 : 2.4;

            if (isHorizontalStrip) {
                // Portrait strip (3:4 iPad / 2:3 iPhone 4S): Giant date on left, Day + Month stacked tightly beside it
                removeClasses(container, ['date-strip-vertical', 'date-block-inline-labels']);
                container.classList.add('date-strip-horizontal');
                clearDateInlineStyles();

                var stripW = Math.min(92 * vmin, vw - 4 * vmin);
                var stripH = Math.max(16 * vmin, availableSpace - 2 * vmin);
                if (dateContainer) {
                    dateContainer.style.width = stripW + 'px';
                    dateContainer.style.height = stripH + 'px';
                }

                var heroNumFont = Math.min(stripH * 0.72, stripW * 0.30);
                var gapPx = Math.round(heroNumFont * 0.16);
                var availTextW = Math.max(40, stripW - heroNumFont * 1.28 - gapPx);
                var maxLabelRatio = activeDateFull ? 0.34 : 0.44;
                var sideLabelFont = Math.min(heroNumFont * maxLabelRatio, availTextW / labelWidthDivisor);

                if (dateLabels) {
                    dateLabels.style.marginLeft = gapPx + 'px';
                }
                if (dateDay) {
                    dateDay.style.fontSize = sideLabelFont + 'px';
                }
                if (dateMonth) {
                    dateMonth.style.fontSize = sideLabelFont + 'px';
                }
                if (dateNumber) {
                    dateNumber.style.fontSize = heroNumFont + 'px';
                }
            } else if (isVerticalStrip) {
                // Landscape narrow sidebar (4:3 iPad / 3:2 iPhone 4S): Day + Month stacked tightly right above Giant date
                removeClasses(container, ['date-strip-horizontal', 'date-block-inline-labels']);
                container.classList.add('date-strip-vertical');
                clearDateInlineStyles();

                var sidebarW = Math.max(15 * vmin, availableSpace - 3 * vmin);
                var sidebarH = Math.min(84 * vmin, vh - 4 * vmin);
                if (dateContainer) {
                    dateContainer.style.width = sidebarW + 'px';
                    dateContainer.style.height = sidebarH + 'px';
                }

                var vertNumFont = Math.min(sidebarW / 1.24, minDimension * 0.30, sidebarH * 0.44);
                var vertMaxRatio = activeDateFull ? 0.32 : 0.44;
                var vertLabelFont = Math.min(sidebarW / labelWidthDivisor, vertNumFont * vertMaxRatio);

                if (dateLabels) {
                    dateLabels.style.marginBottom = Math.max(6, Math.round(vertNumFont * 0.08)) + 'px';
                }
                if (dateDay) {
                    dateDay.style.fontSize = vertLabelFont + 'px';
                }
                if (dateMonth) {
                    dateMonth.style.fontSize = vertLabelFont + 'px';
                }
                if (dateNumber) {
                    dateNumber.style.fontSize = vertNumFont + 'px';
                }
            } else {
                // Classic squarish block (16:9 TV/desktop, 2:1 modern phones): Tight labels directly above Giant date
                removeClasses(container, ['date-strip-horizontal', 'date-strip-vertical']);
                clearDateInlineStyles();

                if (!activeDateFull) {
                    container.classList.add('date-block-inline-labels');
                } else {
                    container.classList.remove('date-block-inline-labels');
                }

                var dateW;
                var dateH;
                if (isLandscape) {
                    dateW = Math.min(62 * vmin, Math.max(15 * vmin, availableSpace - 4 * vmin));
                    dateH = Math.min(82 * vmin, vh);
                } else {
                    dateW = Math.min(86 * vmin, vw - 6 * vmin);
                    dateH = Math.min(82 * vmin, Math.max(20 * vmin, availableSpace - 6 * vmin));
                    if (dateContainer) {
                        dateContainer.style.marginTop = (2 * vmin) + 'px';
                    }
                }
                if (dateContainer) {
                    dateContainer.style.width = dateW + 'px';
                    dateContainer.style.height = dateH + 'px';
                }

                var blockNumFont = Math.min(48 * vmin, dateW / 1.25, dateH * 0.56);
                var blockLabelFont = activeDateFull
                    ? Math.min(11 * vmin, dateW / 5.4, blockNumFont * 0.28)
                    : Math.min(13 * vmin, dateW / 4.2, blockNumFont * 0.34);

                if (dateLabels) {
                    dateLabels.style.marginBottom = Math.max(6, Math.round(blockNumFont * 0.06)) + 'px';
                }
                if (dateDay) {
                    dateDay.style.fontSize = blockLabelFont + 'px';
                }
                if (dateMonth) {
                    dateMonth.style.fontSize = blockLabelFont + 'px';
                }
                if (dateNumber) {
                    dateNumber.style.fontSize = blockNumFont + 'px';
                }
            }
        }

        updateDate(true);
    }

    function updateTime() {
        if (clockTimer) {
            clearTimeout(clockTimer);
            clockTimer = null;
        }

        var date = new Date();
        var milliseconds = date.getMilliseconds();

        // Keep ticks aligned to whole seconds across devices
        var lag = milliseconds < 500 ? milliseconds : milliseconds - 1000;
        var nextTime = 1000 - lag;
        clockTimer = setTimeout(updateTime, nextTime);

        var hours = date.getHours();
        var minutes = date.getMinutes();
        var seconds = date.getSeconds();
        var secondsRounded = Math.round(seconds + milliseconds / 1000);

        var hourRotation = 30 * hours + minutes / 2 + seconds / 120;
        var minuteRotation = 6 * minutes + secondsRounded / 10;

        var secondRotation;
        if (activeSecondsMode === 'smooth') {
            secondRotation = 6 * (seconds + milliseconds / 1000);
        } else {
            secondRotation = 6 * secondsRounded;
        }

        if (activeSecondsMode === 'smooth' || activeSecondsMode === 'analog') {
            if (secondRotation < lastSecondRotation - 180) {
                rotationOffset += 360;
            }
            lastSecondRotation = secondRotation;
            secondRotation = secondRotation + rotationOffset;
        }

        setTransform(hourWrapper, 'rotate(' + hourRotation + 'deg)');
        setTransform(minuteWrapper, 'rotate(' + minuteRotation + 'deg)');
        setTransform(secondWrapper, 'rotate(' + secondRotation + 'deg)');

        updateDate(false);
    }

    function hideCursor() {
        document.body.classList.add('hide-cursor');
    }

    function showCursor() {
        document.body.classList.remove('hide-cursor');
        if (cursorTimeout) {
            clearTimeout(cursorTimeout);
        }
        cursorTimeout = setTimeout(hideCursor, 10000);
    }

    function hideSettingsButton() {
        if (!settingsButton) {
            return;
        }
        settingsButton.classList.remove('visible');
        if (document.activeElement === settingsButton && settingsButton.blur) {
            settingsButton.blur();
        }
        if (hideSettingsTimer) {
            clearTimeout(hideSettingsTimer);
            hideSettingsTimer = null;
        }
    }

    function showSettingsButton() {
        if (!settingsButton || isSettingsOpen) {
            return;
        }
        settingsButton.classList.add('visible');
        if (hideSettingsTimer) {
            clearTimeout(hideSettingsTimer);
        }
        hideSettingsTimer = setTimeout(hideSettingsButton, 5000);
    }

    function updateSecondsModeVisibility(showSeconds) {
        if (!secondsModeContainer) {
            return;
        }
        if (showSeconds) {
            secondsModeContainer.classList.add('visible');
        } else {
            secondsModeContainer.classList.remove('visible');
        }
    }

    function updateDateFormatVisibility(showDate) {
        if (!dateFormatContainer) {
            return;
        }
        if (showDate) {
            dateFormatContainer.classList.add('visible');
        } else {
            dateFormatContainer.classList.remove('visible');
        }
    }

    function populateSettingsForm() {
        if (styleSelect) {
            styleSelect.innerHTML = '';
            for (var i = 0; i < STYLES.length; i++) {
                var opt = document.createElement('option');
                opt.value = STYLES[i];
                opt.textContent = STYLES[i];
                styleSelect.appendChild(opt);
            }
            styleSelect.value = previousStyle;
        }
        if (themeSelect) {
            themeSelect.value = previousTheme;
        }
        if (secondsCheckbox) {
            secondsCheckbox.checked = previousSeconds;
            updateSecondsModeVisibility(previousSeconds);
        }
        if (secondsModeSelect) {
            secondsModeSelect.value = previousSecondsMode;
        }
        if (dateCheckbox) {
            dateCheckbox.checked = previousDate;
            updateDateFormatVisibility(previousDate);
        }
        if (dateFullCheckbox) {
            dateFullCheckbox.checked = previousDateFull;
        }
    }

    function openSettings() {
        if (!settingsOverlay) {
            return;
        }
        previousStyle = getStyleFromUrlOrDefault();
        previousTheme = getThemeFromUrlOrDefault();
        previousSeconds = getSecondsFromUrlOrDefault();
        previousSecondsMode = getSecondsModeFromUrlOrDefault();
        previousDate = getDateFromUrlOrDefault();
        previousDateFull = getDateFullFromUrlOrDefault();

        populateSettingsForm();
        isSettingsOpen = true;
        settingsOverlay.classList.remove('hidden');
        hideSettingsButton();

        if (styleSelect) {
            try {
                styleSelect.focus();
            } catch (e) {
                // Ignore focus error on touch devices
            }
        }
    }

    function closeSettings(revert) {
        if (!settingsOverlay || !isSettingsOpen) {
            return;
        }
        isSettingsOpen = false;
        settingsOverlay.classList.add('hidden');

        if (revert) {
            if (previousStyle !== null) {
                applyStyle(previousStyle, false, true);
            }
            if (previousTheme !== null) {
                applyTheme(previousTheme, false, true);
            }
            if (previousSeconds !== null) {
                applySeconds(previousSeconds, false, true);
            }
            if (previousSecondsMode !== null) {
                applySecondsMode(previousSecondsMode, false, true);
            }
            if (previousDate !== null) {
                applyDate(previousDate, false, true);
            }
            if (previousDateFull !== null) {
                applyDateFull(previousDateFull, false, true);
            }
        }

        previousStyle = null;
        previousTheme = null;
        previousSeconds = null;
        previousSecondsMode = null;
        previousDate = null;
        previousDateFull = null;
    }

    function saveSettings() {
        var nextStyle = (styleSelect && styleSelect.value) ? styleSelect.value : getStyleFromUrlOrDefault();
        var nextTheme = (themeSelect && themeSelect.value) ? themeSelect.value : getThemeFromUrlOrDefault();
        var nextSeconds = secondsCheckbox ? secondsCheckbox.checked : getSecondsFromUrlOrDefault();
        var nextSecondsMode = (secondsModeSelect && secondsModeSelect.value) ? secondsModeSelect.value : getSecondsModeFromUrlOrDefault();
        var nextDate = dateCheckbox ? dateCheckbox.checked : getDateFromUrlOrDefault();
        var nextDateFull = dateFullCheckbox ? dateFullCheckbox.checked : getDateFullFromUrlOrDefault();

        applyStyle(nextStyle, true, true);
        applyTheme(nextTheme, true, true);
        applySeconds(nextSeconds, true, true);
        applySecondsMode(nextSecondsMode, true, true);
        applyDate(nextDate, true, true);
        applyDateFull(nextDateFull, true, true);

        updateUrlParameters({
            style: nextStyle,
            theme: nextTheme,
            seconds: nextSeconds,
            secondsMode: nextSecondsMode,
            date: nextDate,
            dateFull: nextDateFull
        });

        closeSettings(false);
        hideSettingsButton();
    }

    function bootFromState(pushStyle) {
        applyStyle(getStyleFromUrlOrDefault(), Boolean(pushStyle), !pushStyle);
        applyTheme(getThemeFromUrlOrDefault(), false, true);
        applySeconds(getSecondsFromUrlOrDefault(), false, true);
        applySecondsMode(getSecondsModeFromUrlOrDefault(), false, true);
        applyDateFull(getDateFullFromUrlOrDefault(), false, true);
        applyDate(getDateFromUrlOrDefault(), false, true);
    }

    function bindEvents() {
        window.addEventListener('resize', updateLayout);
        window.addEventListener('orientationchange', function () {
            updateLayout();
            setTimeout(updateLayout, 150);
        });

        document.addEventListener('visibilitychange', function () {
            if (!document.hidden) {
                updateLayout();
                updateTime();
            }
        });

        if (systemLightQuery) {
            var onSystemThemeChange = function () {
                if (activeTheme === 'system') {
                    syncResolvedTheme('system');
                }
            };
            if (systemLightQuery.addEventListener) {
                systemLightQuery.addEventListener('change', onSystemThemeChange);
            } else if (systemLightQuery.addListener) {
                systemLightQuery.addListener(onSystemThemeChange);
            }
        }

        document.addEventListener('mousemove', showCursor);
        document.addEventListener('mousedown', showCursor);
        document.addEventListener('keydown', function (e) {
            showCursor();
            var key = e.key || e.keyCode;
            if (isSettingsOpen && (key === 'Escape' || key === 'Esc' || key === 27)) {
                closeSettings(true);
            }
        });

        if (mainContainer) {
            mainContainer.addEventListener('click', showSettingsButton);
            mainContainer.addEventListener('touchstart', showSettingsButton);
        }

        if (settingsButton) {
            settingsButton.addEventListener('focus', showSettingsButton);
            settingsButton.addEventListener('click', function (e) {
                e.stopPropagation();
                openSettings();
            });
        }

        if (settingsForm) {
            settingsForm.addEventListener('submit', function (e) {
                e.preventDefault();
                saveSettings();
            });
        }

        if (saveButton) {
            saveButton.addEventListener('click', saveSettings);
        }

        if (cancelButton) {
            cancelButton.addEventListener('click', function () {
                closeSettings(true);
            });
        }

        if (settingsOverlay) {
            settingsOverlay.addEventListener('click', function (e) {
                if (e.target === settingsOverlay) {
                    closeSettings(true);
                }
            });
        }

        if (styleSelect) {
            styleSelect.addEventListener('change', function (e) {
                applyStyle(e.target.value, false, true);
            });
        }

        if (themeSelect) {
            themeSelect.addEventListener('change', function (e) {
                applyTheme(e.target.value, false, true);
            });
        }

        if (secondsCheckbox) {
            secondsCheckbox.addEventListener('change', function (e) {
                var show = e.target.checked;
                applySeconds(show, false, true);
                updateSecondsModeVisibility(show);
            });
        }

        if (secondsModeSelect) {
            secondsModeSelect.addEventListener('change', function (e) {
                applySecondsMode(e.target.value, false, true);
            });
        }

        if (dateCheckbox) {
            dateCheckbox.addEventListener('change', function (e) {
                var show = e.target.checked;
                applyDate(show, false, true);
                updateDateFormatVisibility(show);
            });
        }

        if (dateFullCheckbox) {
            dateFullCheckbox.addEventListener('change', function (e) {
                applyDateFull(e.target.checked, false, true);
            });
        }

        window.addEventListener('popstate', function () {
            bootFromState(false);
        });

        window.addEventListener('hashchange', function () {
            bootFromState(false);
        });
    }

    buildDial();
    bootFromState(false);
    updateTime();
    showCursor();
    bindEvents();
})();
