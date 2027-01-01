const THEME_COLOR = "#0d0e11";

const FONT_STYLESHEET =
  "https://fonts.googleapis.com/css2?family=Commissioner:wght@400;500;600" +
  "&family=Fira+Code:wght@400;500" +
  "&family=Google+Sans+Flex:wght@500;600&display=swap";

/**
 * The part of `<head>` React owns: React 19 hoists `<title>`, `<meta>` and `<link>` into the
 * document head, so the tab title, the theme colour, the icons and the font requests are
 * declared next to the app instead of in the Vite host page.
 *
 * The host page keeps what cannot be a component: `<!doctype>`, `<html class="dark">`, the
 * `#root` mount point, and the one inline rule that paints the dark background before the
 * bundle has parsed — otherwise the first frame is white.
 */
export function DocumentHead() {
  return (
    <>
      <title>Audio Story</title>
      <meta name="theme-color" content={THEME_COLOR} />
      <link rel="icon" type="image/png" href="/favicon.png" />
      <link rel="apple-touch-icon" href="/logo.png" />
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link rel="stylesheet" precedence="default" href={FONT_STYLESHEET} />
    </>
  );
}
