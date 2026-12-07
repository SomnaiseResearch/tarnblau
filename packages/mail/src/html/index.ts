/**
 * Dependency-free HTML e-mail rendering: table layout, inline styles, one progressive style block, pixel art from
 * table cells and no images or remote content of any kind.
 */
export type { StatTile } from './components.ts';
export { escapeHtml, type HtmlValue, headerSafe, html, raw, type SafeHtml, safeUrl } from './escape.ts';
export { type FormalLetter, type LetterBlock, renderLetter, renderLetterBody } from './letter.ts';
export { pageUrl, type SiteLocale, type SitePage, siteLocale, sitePaths, siteUrl } from './links.ts';
export {
  type Inline,
  type MailSettings,
  type NoticeBlock,
  type NoticeMail,
  type RenderedMail,
  renderNotice,
} from './notice.ts';
export type { IconName } from './pixels.ts';
