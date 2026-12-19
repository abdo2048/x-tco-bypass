# x-tco-bypass

A userscript for X (Twitter) that opens links in posts directly, without the `t.co` redirect.

## Installation

1. Install a userscript manager: [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Open [x-tco-bypass.user.js](https://raw.githubusercontent.com/digital-bombyx/x-tco-bypass/main/x-tco-bypass.user.js) and confirm the installation.

Updates are pulled automatically from this repository.

## How it works

- X often keeps the full URL inside the link, split into hidden and visible parts with a decorative `…`. The `…` can come at the end (hidden `https://`, visible part, hidden rest, `…`) or at the start (`…`, hidden beginning, visible end). The script joins the parts and drops the `…`.
- Older X markup stored the full URL in the `title` attribute; it is still used when present.
- Some links carry only truncated text (like `github.com/user/repo-…`) and no full URL at all. When you hover such a link (or click it), the script asks `t.co` where it leads: an anonymous request without cookies, made once per link. Truncated text itself is never used as a URL.
- Each link's `href` is replaced with the real URL, so hovering shows where the link actually goes.
- The script handles the click itself and opens the link in a new tab, so X cannot swap the URL. Middle click and Ctrl+click open the tab in the background.
- Text posts get a **Copy post text** button. When the script has extracted one or more real URLs, a **Copy links only** button is also shown. Buttons briefly confirm when copying succeeds and follow the post text color in light and dark themes.

## Credits

The idea comes from the [Bypass t.co on X](https://greasyfork.org/scripts/569049-bypass-t-co-on-x) script on Greasy Fork. This version is adapted to the current X markup.

## License

[MIT](LICENSE)
