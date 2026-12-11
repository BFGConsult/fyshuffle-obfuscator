import { genPerm, nextRand, permuteArray, unpermuteArray, validateKey_internal } from './fyshuffle-core.js';
import { FYForward, FYBackward } from './fyshuffle-crypto.js';

const deprecatedWarnings = {};

function warnDeprecated(name, replacement) {
    if (deprecatedWarnings[name]) {
        return;
    }
    deprecatedWarnings[name] = true;
    console.warn(`FYShuffle: ${name}() is deprecated; use ${replacement} instead.`);
}

function normalizeTarget(target) {
    if (typeof target !== 'string') {
        throw new TypeError('FYShuffle target values must be strings');
    }
    if (/^[A-Za-z0-9_-]+$/.test(target)) {
        return '.' + escapeCssIdentifier(target);
    }
    return target;
}

function escapeCssIdentifier(value) {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
        return CSS.escape(value);
    }

    let escaped = '';
    for (let index = 0; index < value.length; index++) {
        const code = value.charCodeAt(index);
        const character = value.charAt(index);

        if (code === 0) {
            escaped += '\uFFFD';
        } else if (
            (code >= 1 && code <= 31) ||
            code === 127 ||
            (index === 0 && code >= 48 && code <= 57) ||
            (index === 1 && code >= 48 && code <= 57 && value.charAt(0) === '-')
        ) {
            escaped += `\\${code.toString(16)} `;
        } else if (index === 0 && code === 45 && value.length === 1) {
            escaped += '\\-';
        } else if (
            code >= 128 ||
            code === 45 ||
            code === 95 ||
            (code >= 48 && code <= 57) ||
            (code >= 65 && code <= 90) ||
            (code >= 97 && code <= 122)
        ) {
            escaped += character;
        } else {
            escaped += `\\${character}`;
        }
    }

    return escaped;
}

function selectTarget(target) {
    return document.querySelectorAll(normalizeTarget(target));
}

function selectDeclarativeTargets() {
    return document.querySelectorAll('[data-fyshuffle]');
}

function replaceWithText(element, text) {
    element.parentNode.insertBefore(document.createTextNode(String(text)), element);
    element.parentNode.removeChild(element);
}

function replaceWithPlainText(element, text) {
    element.parentNode.insertBefore(document.createTextNode(String(text)), element);
    element.parentNode.removeChild(element);
}

const transformByMode = {
    mailto: transformMailtoElement,
    link: transformLinkElement,
    text: transformTextElement,
    scramble: transformScrambleElement,
};

const linkProtocols = new Set(['https:', 'http:', 'mailto:', 'tel:', 'sms:']);

function transformLinkElement(element, key) {
    const payload = JSON.parse(FYBackward(element.dataset.content, key));
    if (!payload || typeof payload.href !== 'string' ||
        (payload.text !== undefined && typeof payload.text !== 'string')) {
        throw new TypeError('FYShuffle: link requires a string href and optional string text');
    }

    const url = new URL(payload.href);
    if (!linkProtocols.has(url.protocol)) {
        throw new TypeError('FYShuffle: unsupported link protocol');
    }

    const anchor = document.createElement('a');
    anchor.href = url.href;
    anchor.textContent = payload.text ?? payload.href;
    element.parentNode.replaceChild(anchor, element);
}

function transformMailtoElement(element, key) {
    const decodedContent = FYBackward(element.dataset['content'], key);
    const compact = parseCompactMailto(decodedContent);
    const target = compact ? compact.to : decodedContent;
    const anchor = document.createElement("a");
    const fields = [];
    const esc = encodeURIComponent;

    function getMailtoField(field) {
        if (compact && field in compact) {
            return compact[field];
        }

        const encodedField = `${field}Content`;
        const hasCleartext = field in element.dataset;
        const hasEncoded = encodedField in element.dataset;

        if (hasCleartext && hasEncoded) {
            throw new Error(`FYShuffle: data-${field} and data-${field}-content cannot both be set`);
        }
        if (hasEncoded) {
            return FYBackward(element.dataset[encodedField], key);
        }
        if (hasCleartext) {
            return element.dataset[field];
        }
        return undefined;
    }

    for (const field of ['cc', 'bcc', 'subject', 'body']) {
        const value = getMailtoField(field);
        if (value !== undefined) {
            fields.push(`${field}=${esc(value)}`);
        }
    }

    let query = '';
    if (fields.length > 0) {
        query = '?' + fields.shift();
        for (const f of fields) {
            query += '&' + f;
        }
    }

    anchor.href = 'mailto:' + encodeMailtoRecipients(target) + query;
    anchor.text = target;
    element.parentNode.replaceChild(anchor, element);
}

function encodeMailtoRecipients(recipients) {
    const addresses = [];
    let start = 0;
    let quoted = false;
    let escaped = false;

    for (let index = 0; index < recipients.length; index++) {
        const character = recipients[index];
        if (escaped) {
            escaped = false;
        } else if (character === '\\') {
            escaped = true;
        } else if (character === '"') {
            quoted = !quoted;
        } else if (character === ',' && !quoted) {
            addresses.push(recipients.slice(start, index));
            start = index + 1;
        }
    }
    addresses.push(recipients.slice(start));

    return addresses
        .map(function (address) {
            return encodeURIComponent(address).replace(/%40|%2B/gi, function (encoded) {
                return decodeURIComponent(encoded);
            });
        })
        .join(',');
}

function parseCompactMailto(value) {
    let payload;
    try {
        payload = JSON.parse(value);
    } catch {
        return null;
    }

    if (!payload || typeof payload !== 'object' || typeof payload.to !== 'string') {
        return null;
    }

    for (const field of ['cc', 'bcc', 'subject', 'body']) {
        if (field in payload && typeof payload[field] !== 'string') {
            return null;
        }
    }

    return payload;
}

function transformTextElement(element, key) {
    replaceWithText(element, FYBackward(element.dataset['content'], key));
}

function transformScrambleElement(element, key) {
    replaceWithText(element, FYForward(element.dataset['content'], key));
}

function applyTarget(target, key, transform) {
    /** @type {NodeListOf<HTMLElement>} */
    const elements = selectTarget(target);

    Array.prototype.forEach.call(elements, function (element) {
        transform(element, key);
    });
}

function validateConfig(config, apiName) {
    if (!config || typeof config !== 'object') {
        throw new TypeError(`FYShuffle.${apiName} requires a config object`);
    }

    return validateConfigKey(config.key, apiName);
}

function validateConfigKey(key, apiName) {
    if (typeof key !== 'number' || !Number.isFinite(key)) {
        throw new TypeError(`FYShuffle.${apiName} requires a numeric key`);
    }

    return validateKey_internal(key, apiName);
}

function applyConfig(config) {
    const key = validateConfig(config, 'apply');

    if (config.mailto !== undefined) {
        applyTarget(config.mailto, key, transformMailtoElement);
    }
    if (config.link !== undefined) {
        applyTarget(config.link, key, transformLinkElement);
    }
    if (config.text !== undefined) {
        applyTarget(config.text, key, transformTextElement);
    }
    if (config.scramble !== undefined) {
        applyTarget(config.scramble, key, transformScrambleElement);
    }
}

function collectConfigTargets(config, key) {
    const seen = new Set();
    const targets = [];
    const addTargets = function (target, transform) {
        if (target === undefined) {
            return;
        }
        Array.prototype.forEach.call(selectTarget(target), function (element) {
            if (seen.has(element)) {
                return;
            }
            seen.add(element);
            targets.push({ element, transform, key });
        });
    };

    addTargets(config.mailto, transformMailtoElement);
    addTargets(config.link, transformLinkElement);
    addTargets(config.text, transformTextElement);
    addTargets(config.scramble, transformScrambleElement);

    return targets;
}

function getDeclarativeTransform(element) {
    const mode = element.dataset.fyshuffle;
    const transform = transformByMode[mode];

    if (!transform) {
        throw new Error(`FYShuffle: unknown data-fyshuffle value "${mode}"`);
    }

    return transform;
}

function parseDeclarativeKey(rawKey) {
    if (rawKey.trim() === '') {
        throw new TypeError('FYShuffle: data-key must be numeric');
    }

    const key = Number(rawKey);
    if (!Number.isFinite(key)) {
        throw new TypeError('FYShuffle: data-key must be numeric');
    }

    return validateKey_internal(key, 'init');
}

function getDeclarativeKey(element, defaultKey) {
    if (!('key' in element.dataset)) {
        if (defaultKey !== undefined) {
            return defaultKey;
        }
        throw new TypeError('FYShuffle: data-key is required for declarative elements');
    }

    return parseDeclarativeKey(element.dataset.key);
}

function validateDeclarativeContent(element) {
    if (!('content' in element.dataset)) {
        throw new TypeError('FYShuffle: data-content is required for declarative elements');
    }
}

function collectDeclarativeTargets(defaultKey) {
    const targets = [];

    Array.prototype.forEach.call(selectDeclarativeTargets(), function (element) {
        validateDeclarativeContent(element);
        targets.push({
            element,
            transform: getDeclarativeTransform(element),
            key: getDeclarativeKey(element, defaultKey),
        });
    });

    return targets;
}

function replaceTargetsWithFallback(targets, fallbackText) {
    targets.forEach(function (target) {
        if (target.element.parentNode) {
            replaceWithPlainText(target.element, getFallbackText(target.element, fallbackText));
        }
    });
}

function getFallbackText(element, fallbackText) {
    if ('fallbackText' in element.dataset) {
        return element.dataset.fallbackText;
    }
    return fallbackText;
}

function applyTargets(targets) {
    targets.forEach(function (target) {
        if (target.element.parentNode) {
            target.transform(target.element, target.key);
        }
    });
}

function observeTargets(targets, config) {
    const pending = new Set(targets);
    const observerOptions = {
        root: config.root || null,
        rootMargin: config.rootMargin || '0px',
        threshold: config.threshold === undefined ? 0 : config.threshold,
    };
    const requiredThreshold = Array.isArray(config.threshold)
        ? Math.max(...config.threshold)
        : (config.threshold === undefined ? 0 : config.threshold);

    function transformTarget(target, observer) {
        if (!pending.has(target)) {
            return;
        }
        pending.delete(target);
        if (observer) {
            observer.unobserve(target.element);
        }
        if (target.element.parentNode) {
            target.transform(target.element, target.key);
        }
    }

    if (typeof IntersectionObserver !== 'function') {
        const fallbackText = config.fallbackText === undefined
            ? 'Protected content unavailable'
            : config.fallbackText;
        replaceTargetsWithFallback(
            targets,
            fallbackText
        );
        return {
            disconnect() {},
            apply() {},
        };
    }

    const observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
            if (!entry.isIntersecting || entry.intersectionRatio < requiredThreshold) {
                return;
            }
            targets.forEach(function (target) {
                if (target.element === entry.target) {
                    transformTarget(target, observer);
                }
            });
        });
    }, observerOptions);

    targets.forEach(function (target) {
        observer.observe(target.element);
    });

    return {
        disconnect() {
            observer.disconnect();
        },
        apply() {
            Array.from(pending).forEach(function (target) {
                transformTarget(target, observer);
            });
        },
    };
}

function observeConfig(config) {
    const key = validateConfig(config, 'observe');
    return observeTargets(collectConfigTargets(config, key), config);
}

function validateInitConfig(config) {
    if (config === undefined) {
        return {};
    }
    if (!config || typeof config !== 'object') {
        throw new TypeError('FYShuffle.init requires a config object');
    }
    if ('immediate' in config && typeof config.immediate !== 'boolean') {
        throw new TypeError('FYShuffle.init immediate must be boolean');
    }
    if ('keyUrl' in config && typeof config.keyUrl !== 'string') {
        throw new TypeError('FYShuffle.init keyUrl must be a string');
    }
    return config;
}

function startInit(config, defaultKey) {
    const targets = collectDeclarativeTargets(defaultKey);
    if (config.immediate === true) {
        applyTargets(targets);
        return {
            disconnect() {},
            apply() {},
        };
    }

    return observeTargets(targets, config);
}

async function fetchInitKey(keyUrl) {
    if (typeof fetch !== 'function') {
        throw new TypeError('FYShuffle.init keyUrl requires fetch');
    }

    const response = await fetch(keyUrl);
    if (!response || response.ok !== true) {
        throw new Error('FYShuffle.init keyUrl request failed');
    }

    const payload = await response.json();
    if (
        !payload ||
        typeof payload !== 'object' ||
        typeof payload.key !== 'number' ||
        !Number.isFinite(payload.key)
    ) {
        throw new TypeError('FYShuffle.init keyUrl response must contain a numeric key');
    }

    return validateKey_internal(payload.key, 'init');
}

function initConfig(config) {
    config = validateInitConfig(config);

    if ('keyUrl' in config) {
        return fetchInitKey(config.keyUrl).then(function (key) {
            return startInit(config, key);
        });
    }

    return startInit(config);
}

/**
 * Decodes a base64-encoded class name and calls mailtoClass with the result.
 *
 * The class name is assumed to be the class name 'email' encoded with key
 *
 * @param {number} key - A numeric key used for decoding obfuscated content.
 * @throws {Error} If the provided class name is not valid base64.
 */
export function mtoClass(key) {
  warnDeprecated('mtoClass', 'FYShuffle.apply({ key, mailto: decodedClass })');
  const decoded = FYForward(atob('ZW1haWw='), key);

  applyConfig({ key, mailto: decoded });
}

/**
 * Replace obfuscated email spans with <a href="mailto:..."> links.
 * Also supports optional `data-cc`, `data-bcc`, `data-subject`, and `data-body` attributes.
 *
 * @param {string} classId - The class name of elements to target (without the dot prefix).
 * @param {number} key - The numeric scramble key used to decode email addresses.
 */
export function mailtoClass(classId, key) {
    warnDeprecated('mailtoClass', `FYShuffle.apply({ key, mailto: "${classId}" })`);
    applyConfig({ key, mailto: classId });
}

/**
 * Replaces obfuscated elements with their decoded plain text content.
 *
 * @param {string} classId - The class name of elements to unscramble.
 * @param {number} key - The numeric scramble key used to decode the content.
 */
export function unscrambleClass(classId, key) {
    warnDeprecated('unscrambleClass', `FYShuffle.apply({ key, text: "${classId}" })`);
    applyConfig({ key, text: classId });
}

/**
 * Replaces visible text elements with scrambled strings.
 *
 * @param {string} classId - The class name of elements to scramble.
 * @param {number} key - The numeric scramble key used to encode the content.
 */
export function scrambleClass(classId, key) {
    warnDeprecated('scrambleClass', `FYShuffle.apply({ key, scramble: "${classId}" })`);
    applyConfig({ key, scramble: classId });
}

globalThis.FYShuffle = {
    FYForward,
    FYBackward,
    genPerm,
    nextRand,
    permuteArray,
    unpermuteArray,
    apply: applyConfig,
    observe: observeConfig,
    init: initConfig,
    mtoClass,
    mailtoClass,
    unscrambleClass,
    scrambleClass,
};
