// ==UserScript==
// @name         Bypass t.co on X
// @namespace    https://github.com/digital-bombyx/x-tco-bypass
// @version      1.6
// @description  Opens links on X.com directly and adds post copy buttons
// @author       digital-bombyx
// @license      MIT
// @homepageURL  https://github.com/digital-bombyx/x-tco-bypass
// @supportURL   https://github.com/digital-bombyx/x-tco-bypass/issues
// @updateURL    https://raw.githubusercontent.com/digital-bombyx/x-tco-bypass/main/x-tco-bypass.user.js
// @downloadURL  https://raw.githubusercontent.com/digital-bombyx/x-tco-bypass/main/x-tco-bypass.user.js
// @match        *://x.com/*
// @match        *://twitter.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=x.com
// @grant        GM_openInTab
// @grant        GM_xmlhttpRequest
// @connect      t.co
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const TCO = /^https?:\/\/t\.co\//i;
    const ELLIPSIS = '…';
    const TWEET_TEXT_SELECTOR = 'div.whitespace-pre-wrap, [data-testid="tweetText"]';

    function injectStyles() {
        const style = document.createElement('style');
        style.textContent = `
            .x-tco-bypass-copy-row {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                margin-top: 8px;
                font-size: 12px;
            }
            .x-tco-bypass-copy-btn {
                appearance: none;
                background: transparent;
                border: 1px solid currentColor;
                border-radius: 9999px;
                color: inherit;
                cursor: pointer;
                font: inherit;
                line-height: 1.25;
                opacity: .8;
                padding: 4px 10px;
                transition: background-color .15s ease, opacity .15s ease, transform .1s ease;
            }
            .x-tco-bypass-copy-btn:hover:not(:disabled):not([data-copy-state]) {
                background: rgba(127, 127, 127, .15);
                opacity: 1;
            }
            .x-tco-bypass-copy-btn:active:not(:disabled) {
                transform: scale(.97);
            }
            .x-tco-bypass-copy-btn:focus-visible {
                outline: 2px solid currentColor;
                outline-offset: 2px;
            }
            .x-tco-bypass-copy-btn:disabled {
                cursor: wait;
            }
            .x-tco-bypass-copy-btn[data-copy-state="success"] {
                background: rgba(0, 186, 124, .15);
                opacity: 1;
            }
            .x-tco-bypass-copy-btn[data-copy-state="error"] {
                background: rgba(244, 33, 46, .12);
                opacity: 1;
            }
        `;
        (document.head || document.documentElement).appendChild(style);
    }

    injectStyles();

    function toUrl(text) {
        text = (text || '').trim();
        if (!text || /\s/.test(text) || !text.includes('.') || text.includes(ELLIPSIS)) return null;
        if (!/^https?:\/\//i.test(text)) text = 'https://' + text;
        try {
            const url = new URL(text);
            return /^https?:$/.test(url.protocol) ? url.href : null;
        } catch {
            return null;
        }
    }

    function isEllipsis(node) {
        return !!node && node.nodeType === Node.ELEMENT_NODE && node.textContent.trim() === ELLIPSIS;
    }

    // A hidden span that carries the part of the URL cut from the visible text
    function isHiddenPart(node) {
        return !!node && node.nodeType === Node.ELEMENT_NODE
            && node.getAttribute('aria-hidden') === 'true' && !!node.textContent.trim();
    }

    // Link text without the decorative "…" spans. X splits a long URL into a
    // hidden part, the visible part and a separate "…" span, either at the end
    // ("https://" hidden, visible, rest hidden, "…") or at the start ("…",
    // beginning hidden, visible end). The "…" only marks a full URL when the
    // hidden part sits right next to it; otherwise the text is really
    // truncated and null is returned.
    function textWithoutEllipsis(link) {
        let text = link.textContent.trim();
        const spans = link.querySelectorAll('span');

        if (text.endsWith(ELLIPSIS)) {
            const last = spans[spans.length - 1];
            if (!isEllipsis(last) || !isHiddenPart(last.previousSibling)) return null;
            text = text.slice(0, -ELLIPSIS.length);
        }
        if (text.startsWith(ELLIPSIS)) {
            const first = spans[0];
            if (!isEllipsis(first) || !isHiddenPart(first.nextSibling)) return null;
            text = text.slice(ELLIPSIS.length);
        }
        return text.trim();
    }

    // Full URL: from the title attribute (older X markup), then from the link text
    function extractRealUrl(link) {
        const fromTitle = toUrl(link.getAttribute('title'));
        if (fromTitle) return fromTitle;
        return toUrl(textWithoutEllipsis(link));
    }

    function setRealUrl(link, realUrl) {
        link.dataset.realUrl = realUrl;
        link.href = realUrl;
    }

    function findPostText(article) {
        if (!article) return null;
        return [...article.querySelectorAll(TWEET_TEXT_SELECTOR)]
            .find((textDiv) => textDiv.closest('article') === article) || null;
    }

    function findPostTextForLink(link) {
        const article = link.closest('article');
        if (!article) return null;

        for (const nested of article.querySelectorAll('article')) {
            if (nested.contains(link)) {
                const textDiv = findPostText(nested);
                if (textDiv) return textDiv;
            }
        }
        return findPostText(article);
    }

    function processLink(link) {
        if (!TCO.test(link.href)) return;
        const realUrl = extractRealUrl(link) || resolved.get(link.href);
        if (realUrl) setRealUrl(link, realUrl);
        const textDiv = findPostTextForLink(link);
        if (textDiv) ensurePostButtons(textDiv);
    }

    function processAll() {
        document.querySelectorAll('a[href^="https://t.co/"]').forEach(processLink);
        document.querySelectorAll('article div.whitespace-pre-wrap, article [data-testid="tweetText"]')
            .forEach(ensurePostButtons);
    }

    // Links whose text is really truncated keep no full URL in the page. t.co
    // answers a browser with a page that has the target URL in a meta refresh
    // and in its <title> (or with a plain redirect), so ask t.co itself,
    // without cookies. Results and requests in flight are cached by t.co URL.
    const resolved = new Map();
    const pending = new Map();

    function parseTcoPage(html) {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const refresh = doc.querySelector('meta[http-equiv="refresh" i]')?.getAttribute('content') || '';
        const match = refresh.match(/url=(.+)$/i);
        return toUrl(match && match[1]) || toUrl(doc.title);
    }

    function resolveTco(tco) {
        if (resolved.has(tco)) return Promise.resolve(resolved.get(tco));
        if (pending.has(tco)) return pending.get(tco);
        const promise = new Promise((resolve) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url: tco,
                anonymous: true,
                redirect: 'manual',
                timeout: 10000,
                onload: (r) => {
                    let url = null;
                    const location = (r.responseHeaders || '').match(/^location:\s*(\S+)/im);
                    if (location) url = toUrl(location[1]);
                    if (!url && r.finalUrl && !TCO.test(r.finalUrl)) url = toUrl(r.finalUrl);
                    if (!url && r.responseText) url = parseTcoPage(r.responseText);
                    resolve(url);
                },
                onerror: () => resolve(null),
                ontimeout: () => resolve(null),
            });
        }).then((url) => {
            pending.delete(tco);
            if (url) resolved.set(tco, url);
            return url;
        });
        pending.set(tco, promise);
        return promise;
    }

    async function resolveLink(link) {
        const tco = link.href;
        const url = await resolveTco(tco);
        if (url && link.href === tco) {
            setRealUrl(link, url);
            const textDiv = findPostTextForLink(link);
            if (textDiv) ensurePostButtons(textDiv);
        }
        return url;
    }

    function getPostText(textDiv) {
        const clone = textDiv.cloneNode(true);
        clone.querySelectorAll('a').forEach((link) => {
            if (link.dataset.realUrl) {
                link.replaceWith(document.createTextNode(link.dataset.realUrl));
            }
        });
        return clone.textContent;
    }

    function getPostLinks(textDiv) {
        const seen = new Set();
        return [...textDiv.querySelectorAll('a[data-real-url]')]
            .map((link) => link.dataset.realUrl)
            .filter((url) => {
                if (!url || seen.has(url)) return false;
                seen.add(url);
                return true;
            })
            .join('\n');
    }

    async function copyText(text) {
        try {
            await navigator.clipboard.writeText(text);
            return;
        } catch {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.style.position = 'fixed';
            textarea.style.opacity = '0';
            textarea.style.left = '-9999px';
            document.body.appendChild(textarea);
            try {
                textarea.select();
                if (!document.execCommand('copy')) {
                    throw new Error('The browser did not copy the text');
                }
            } finally {
                textarea.remove();
            }
        }
    }

    const feedbackTimers = new WeakMap();

    async function copyWithFeedback(button, getText) {
        const previousTimer = feedbackTimers.get(button);
        if (previousTimer) clearTimeout(previousTimer);

        button.disabled = true;
        try {
            const text = getText();
            if (!text) {
                button.textContent = 'Nothing to copy';
                button.dataset.copyState = 'error';
            } else {
                await copyText(text);
                button.textContent = 'Copied';
                button.dataset.copyState = 'success';
            }
        } catch (error) {
            button.textContent = 'Copy failed';
            button.dataset.copyState = 'error';
            console.error('Could not copy post content', error);
        } finally {
            button.disabled = false;
            feedbackTimers.set(button, setTimeout(() => {
                button.textContent = button.dataset.copyLabel;
                delete button.dataset.copyState;
                feedbackTimers.delete(button);
            }, 1500));
        }
    }

    const textDivByRow = new WeakMap();

    function createCopyButton(row, action, label, getText) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'x-tco-bypass-copy-btn';
        button.dataset.copyAction = action;
        button.dataset.copyLabel = label;
        button.textContent = label;
        button.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            copyWithFeedback(button, () => getText(textDivByRow.get(row)));
        });
        return button;
    }

    function ensurePostButtons(textDiv) {
        if (!textDiv.textContent.trim()) return;

        const parent = textDiv.parentElement;
        if (!parent) return;

        let row = parent.nextElementSibling;
        if (!row?.classList.contains('x-tco-bypass-copy-row')) {
            row = document.createElement('div');
            row.className = 'x-tco-bypass-copy-row';
            parent.insertAdjacentElement('afterend', row);
        }
        textDivByRow.set(row, textDiv);

        if (!row.querySelector('[data-copy-action="post"]')) {
            row.appendChild(createCopyButton(row, 'post', 'Copy post text', getPostText));
        }

        const linksButton = row.querySelector('[data-copy-action="links"]');
        if (getPostLinks(textDiv)) {
            if (!linksButton) {
                row.appendChild(createCopyButton(row, 'links', 'Copy links only', getPostLinks));
            }
        } else {
            linksButton?.remove();
        }
    }

    // Process links added while scrolling, at most once per frame
    let scheduled = false;
    new MutationObserver(() => {
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(() => {
            scheduled = false;
            processAll();
        });
    }).observe(document.body, { childList: true, subtree: true });
    processAll();

    // On hover fix href again in case X re-rendered the link back to t.co,
    // and ask t.co about links whose text is really truncated
    document.addEventListener('mouseover', (e) => {
        const link = e.target.closest?.('a[href]');
        if (!link) return;
        processLink(link);
        if (TCO.test(link.href)) resolveLink(link);
    }, true);

    // Open the link ourselves so X's own click handler cannot swap the URL.
    // Middle click and Ctrl/Cmd+click open the tab in the background.
    function onClick(e) {
        if (e.button !== 0 && e.button !== 1) return;
        const link = e.target.closest?.('a[href]');
        if (!link) return;
        processLink(link);
        const known = !!link.dataset.realUrl && link.href === link.dataset.realUrl;
        if (!known && !TCO.test(link.href)) return;

        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        const background = e.button === 1 || e.ctrlKey || e.metaKey;
        const open = (url) => GM_openInTab(url, { active: !background, insert: true, setParent: true });
        if (known) {
            open(link.href);
        } else {
            // Not resolved yet: ask t.co, fall back to the t.co link itself
            const tco = link.href;
            resolveLink(link).then((url) => open(url || tco));
        }
    }

    window.addEventListener('click', onClick, true);
    window.addEventListener('auxclick', onClick, true);
})();
