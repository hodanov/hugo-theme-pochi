// Minimal Playwright config for theme E2E
const path = require("path");
const E2E_PORT = process.env.E2E_PORT || "10391";
const baseURL = process.env.E2E_BASE_URL || `http://127.0.0.1:${E2E_PORT}/`;
const themeRoot = path.resolve(__dirname);
const themesDir = path.dirname(themeRoot);
const themeName = path.basename(themeRoot);

// A second server with analytics and ads set up, for f-29 only, so that the
// other tests never ask Google for anything. The tests answer for Google
// themselves (stubs), and the IDs are made up.
const TAGS_PORT = process.env.E2E_TAGS_PORT || "10392";
const tagsURL = `http://127.0.0.1:${TAGS_PORT}/`;
const AD_CLIENT = "0000000000000000";
const tagsEnv = {
  HUGO_SERVICES_GOOGLEANALYTICS_ID: "G-E2ETEST000",
  HUGO_PARAMS_GOOGLEADSENSEID: AD_CLIENT,
  // The shape of the code AdSense hands out: loader, unit, request
  HUGO_PARAMS_GOOGLEADSENSECODE: `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-${AD_CLIENT}" crossorigin="anonymous"></script><ins class="adsbygoogle" style="display:block" data-ad-client="ca-pub-${AD_CLIENT}" data-ad-slot="0000000000" data-ad-format="auto" data-full-width-responsive="true"></ins><script>(adsbygoogle = window.adsbygoogle || []).push({});</script>`,
};

const serve = (port, url) =>
  `hugo serve -s example_site --themesDir ${themesDir} -t ${themeName} --disableFastRender --bind 127.0.0.1 --port ${port} --baseURL ${url} --buildDrafts --buildFuture`;
const reuseExistingServer = process.env.E2E_REUSE_SERVER === "1";

/** @type {import('@playwright/test').PlaywrightTestConfig} */
const config = {
  testDir: "tests/e2e",
  timeout: 60 * 1000,
  expect: { timeout: 10 * 1000 },
  use: {
    baseURL,
    headless: true,
  },
  webServer: [
    {
      command: serve(E2E_PORT, baseURL),
      url: baseURL,
      reuseExistingServer,
      timeout: 120 * 1000,
    },
    {
      // Not to example_site/public, where the first server writes its pages
      command: `${serve(TAGS_PORT, tagsURL)} --renderToMemory`,
      url: tagsURL,
      env: tagsEnv,
      reuseExistingServer,
      timeout: 120 * 1000,
    },
  ],
};

module.exports = config;
