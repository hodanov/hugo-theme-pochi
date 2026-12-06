# ADR: PJAX をやめて、ブラウザ標準の遷移（MPA + Speculation Rules）にするか

- 状態：**撤回**（2026-12-06。一度は PJAX をやめると決めたが、本番で遷移が遅く感じたため、PJAX に戻した）
- 日付：2026-12-06
- 関連：ロードマップ P8（`2026-10-19_design-refinement-roadmap.md`）、スパイク hugo-theme-pochi#315（マージしない）

## 問い

PJAX（`assets/js/navigation.js`、570 行）をやめても、SPA のようにストレスの無い遷移ができるか。

ユーザーは動きを少なくしたい（#301 でページ遷移の演出を外した）。なので、比べるのは速さと正しさで、アニメーションは比べない。

## 結論

**PJAX をやめて、MPA + Speculation Rules（prerender、moderate）にする。** 提案のときに残っていた実機での確認は、ユーザーが済ませた。

ただし、次の 2 つが残っている。

1. 進む操作で、モバイル 4G 相当の Chrome（prefetch で計測）だけ、判断の基準（p75 の差が +50ms 以内）を 4〜7ms 超えた。
   - それでも、値は 82〜87ms で、操作がすぐ反映されたと感じる 100ms を下回る。
   - 本番で使う prerender は、自動の計測では確かめられない（後述）。
2. 実機の Chrome で、prerender が `Ready` になり、使われることを確かめる必要がある。

理由：

- **戻る操作は、MPA の方がはっきり良い**。
  - PJAX は、戻るとスクロール位置を失っていた（全環境で 0/10）。これは今の不具合。
  - MPA は、全環境で元の位置に戻った（10/10）。Chrome では bfcache から復元された。
  - モバイル 4G では、戻る時間が PJAX の 275〜378ms から、MPA の 79〜116ms に縮んだ。
- **進む操作の差は数十 ms**。どの環境でも 100ms 未満で、体感の差は小さい。
- **抱えるものが大きく減る**。
  - 消せるもの：
    - `navigation.js`
    - head とヘッダーの同期
    - 読み上げの代わりの仕組み（`#pjax-announcer`）
    - 広告・Giscus・検索の再初期化
    - `pochi:afterSwap` を待つ 5 か所
  - 2 ページ目以降も、CrUX の CWV に正しく入るようになる。
  - JS のバンドルは、gzip 後で 9.1KB から 6.8KB に減る。

## 撤回（2026-12-06）

PJAX をやめた変更（hugo-theme-pochi#317）を本番（hodalog.com）にデプロイしたところ、ページ遷移が明らかに遅く感じた。ローカルでは、PJAX と MPA の体感に差は無かった。そこで、#317 を revert して PJAX に戻した。

本番でだけ遅く感じた理由（推測。計測はしていない）：

- **計測は外部への通信を遮断していた。**
  - GA4・AdSense・いいね API・Giscus を含まない条件で比べていた。
  - MPA では、遷移のたびにこれらのスクリプトを読み込み、実行し直す。PJAX では、ドキュメントを読み直さないので、GA4 などは読み込み直さない。広告と Giscus も、差し替えた部分の初期化だけで済む。
  - ローカルの確認（`make server`）にも、これらは載っていない。
- **prerender は、自動の計測では測れていなかった**（落とし穴の 4）。本番で prerender が効いていたか、効いても広告などの読み込みで重くなっていたかは、確かめていない。
- Safari と Firefox は、Speculation Rules に対応していない。先読みが無いまま、毎回ドキュメントを読み込み直す。

残る課題：

- PJAX で戻るとスクロール位置を失う不具合（「次の手順」の 3）は、まだ直っていない。別の PR で直す。
- もう一度 MPA を検討するなら、本番と同じ外部スクリプトを載せた状態で、実機で比べる。

## 調査：標準の技術（2026-12 時点）

| 技術                                  | 何をするか                                                                                        | 対応                                                                                                     | このサイトでの扱い                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Speculation Rules API                 | 次のページを prefetch または prerender する。prerender なら、クリックした時点で描画が終わっている | Chromium だけ。Safari は Technology Preview で実装中、Firefox は未対応。対応していないブラウザは無視する | 採用する。`document` ルール、`moderate`                                  |
| bfcache                               | 戻る / 進むで、ページを状態ごと復元する                                                           | 主要なブラウザすべて                                                                                     | 条件（HTML に `no-store` を付けない、`unload` を使わない）を満たしている |
| paint holding                         | 同じオリジン内の遷移で、次のページが描けるまで前の画面を残す。白い画面のチラつきが出ない          | Chromium・Safari                                                                                         | そのまま効く                                                             |
| クロスドキュメントの View Transitions | MPA の遷移に演出を付ける                                                                          | Chrome 126 以降、Safari 18.2 以降                                                                        | 採用しない（動きを少なくする方針）                                       |

`moderate` のきっかけ：

- デスクトップ：hover が約 200ms 続いたとき
- モバイル（2025-08 から）：スクロールが止まって 500ms 後に、画面内の目立つリンクを対象にする

上限は、モバイルで prefetch 6 件、prerender 2 件。

## 計測

### 条件

- サイト：hodalog を、同じテーマのコミット（スパイク `4f649af`）で 2 通りにビルドした。違いは `params.navigation.mode`（`pjax` / `mpa`）だけ。
  - MPA は、自動の計測では prefetch を使った。理由は後述の落とし穴を参照。
- 配信：ローカルの静的サーバー。キャッシュのヘッダーは hodalog の `_headers` と同じにした（HTML は `max-age=0, must-revalidate`、それ以外は `immutable`）。
  - CF Pages のプレビュー（`*.pages.dev`）は、Cloudflare の設定で hodalog.com に 301 で転送されるため使えなかった。
- 外部への通信は、存在しないプロキシに向けて遮断した。GA・AdSense・いいね API は含まない。
- 操作：
  - 進む：リンクに 300ms ホバーしてからクリックした。シナリオは「一覧 → 記事」と「記事 → 前の記事」。
  - 戻る：900px スクロールしてから遷移し、戻った。
- 時間：ページの中の時計（`performance.timeOrigin`）で測った。クリックした時刻から、新しい h1 が描画された最初のフレームまで。
- 回数：進むが 20 回、戻るが 10 回。
- 環境：
  - Chrome（Chromium 158）：デスクトップ（1280×900）と、モバイル 4G（Pixel 7 のエミュレーション、RTT 150ms、1.6Mbps、CPU 4 倍遅く）
  - WebKit 27.2：デスクトップと、iPhone 13 のエミュレーション。回線と CPU は絞れない。

### 結果（中央値 / p75、ms）

| 環境                | シナリオ    | 進む PJAX | 進む MPA | 戻る PJAX |  戻る MPA | スクロール復元 PJAX / MPA |
| ------------------- | ----------- | --------: | -------: | --------: | --------: | ------------------------- |
| Chrome デスクトップ | 一覧 → 記事 |   28 / 30 |  44 / 46 |   30 / 39 |   55 / 56 | 0/10 / 10/10              |
| Chrome デスクトップ | 記事 → 記事 |   28 / 29 |  39 / 43 |   30 / 30 |   44 / 47 | 0/10 / 10/10              |
| Chrome モバイル 4G  | 一覧 → 記事 |   29 / 30 |  85 / 87 | 376 / 378 | 114 / 116 | 0/10 / 10/10              |
| Chrome モバイル 4G  | 記事 → 記事 |   30 / 30 |  82 / 84 | 275 / 280 |   79 / 84 | 0/10 / 10/10              |
| WebKit デスクトップ | 一覧 → 記事 |   33 / 34 |  45 / 46 |   44 / 45 |   82 / 87 | 0/10 / 10/10              |
| WebKit デスクトップ | 記事 → 記事 |   31 / 32 |  49 / 49 |   38 / 38 |   56 / 58 | 0/10 / 10/10              |
| WebKit iPhone       | 一覧 → 記事 |   63 / 64 |  54 / 55 |   72 / 72 |   79 / 80 | 0/10 / 10/10              |
| WebKit iPhone       | 記事 → 記事 |   59 / 60 |  65 / 66 |   66 / 67 |   51 / 54 | 0/10 / 10/10              |

結果の補足：

- **Chrome**
  - MPA は、20/20 回で prefetch した HTML を使った（`deliveryType: navigational-prefetch`）。
  - 戻る操作は、10/10 回で bfcache から復元された。
- **WebKit**
  - Playwright の WebKit では bfcache が働かなかった（0/10）。それでもスクロール位置は戻った。本物の Safari は bfcache に対応している。
  - 回線を絞れないので、Safari の 4G での値は推定になる。MPA では HTML を先読みしないので、HTML の往復 1 回分（RTT 約 150ms と転送時間）が加わる。PJAX も touchstart から取りに行くので、差は小さいはず。
- **PJAX の戻る操作**：どの環境でもスクロール位置を失った（`popstate` で HTML を取り直し、`scroll: "preserve"` で差し替えるため）。これは、PJAX を残す場合でも直すべき不具合。

### 計測の落とし穴（再計測するときの注意）

最初の計測では、どれも MPA を不当に遅く見せていた。

1. **Playwright の `route()` を使うと、HTTP キャッシュが無効になる。**
   - MPA は、遷移のたびに CSS と JS を取り直していた。モバイル 4G で約 600ms に見えた。
   - 外部の遮断には、存在しないプロキシ（`bypass: 127.0.0.1`）を使う。
2. **Playwright の Chromium は、既定で `--disable-back-forward-cache` 付きで起動する。**
   - `ignoreDefaultArgs` で外す。
   - bfcache から戻ると load が発火しないので、`goBack` は `waitUntil: "commit"` で待つ。
3. **`waitForFunction` を遷移の前に仕掛けると、ページを作り直すまでの待ちが測定値に入る。**
   - 時間は、ページの中の時計で測る。
4. **Chrome は、CDP で操作している間は prerender を止める**（`PrerenderingDisabledByDevTools`）。
   - prerender は、自動の計測では測れない。
5. **URLPattern の `"/*\\?*"` は、すべての URL に一致する。**
   - `not href_matches` で使うと、先読みの対象が 0 件になる。
   - クエリ付きの URL は、`selector_matches` の `[href*='?']` で除外する。

計測のスクリプト（`nav-bench.cjs`）と生データは、スパイクの作業ディレクトリに置いた。リポジトリには入れていない。

## 判断の基準と結果

| 基準（プランで先に決めたもの）                          | 結果                                                                                                              |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Chrome：進むの p75 の差が +50ms 以内                    | デスクトップ：+14〜16ms で満たす。モバイル 4G：+54〜57ms で、4〜7ms 超えた（prefetch で計測。prerender は未計測） |
| Safari：4G 相当で p75 が 300ms 以内、白フラッシュが無い | ローカルでは 46〜66ms。4G は推定で 200〜250ms。実機で確かめる                                                     |
| 戻る：bfcache で戻り、スクロール位置が元に戻る          | 満たす（Chrome は bfcache、全環境でスクロール位置が戻る）                                                         |
| prerender の副作用（いいね、広告、計測）が無い          | 未確認。実機で確かめる                                                                                            |

## 次の手順

1. **実機で確かめる**（ユーザーの手で）
   - Chrome（デスクトップと Android）：DevTools の Application タブで Speculative loads を開き、prerender が `Ready` になって使われるか。体感も見る。
   - Safari（iPhone）：遷移と戻るの体感。
   - 確かめる場所：CF Pages のプレビューが本番に転送されるので、`make server` などで、hodalog のスパイクのブランチ（`spike/p8-mpa`）をローカルで動かす。
2. **やめると決めた場合、次の PR で行うこと**
   - 削除する：
     - `navigation.js`
     - `#pjax-announcer`
     - `pochi:afterSwap` の待ち受け（code-copy、archives-toggle、scrollspy、like-button）
     - main.js の検索フォームの PJAX
     - `params.viewTransitions` の残り
     - E2E：f-12、f-17 の PJAX の部分
   - 足す：
     - `head/speculation_rules.html`（prerender、moderate）
     - bfcache から戻ったときのテーマの当て直し（`pageshow`）
   - prerender の対策：いいねの数の取得、GA4、AdSense を、`document.prerendering` の間は動かさない。GA4 と AdSense は自分で対応している。いいねは `prerenderingchange` まで待たせる。
   - E2E を足す：
     - 戻るとスクロール位置が戻る
     - `speculationrules` の JSON が正しく、クエリ付きの URL と `/search/` が除外されている
3. **残す場合**：PJAX の戻る操作でスクロール位置を失う不具合を直す（`history.scrollRestoration` と位置の保存）。

## 出典

- [Prerender pages in Chrome（Chrome for Developers）](https://developer.chrome.com/docs/web-platform/prerender-pages)
- [Guide to implementing speculation rules（Chrome for Developers）](https://developer.chrome.com/docs/web-platform/implementing-speculation-rules)
- [Speculation Rules API（MDN）](https://developer.mozilla.org/en-US/docs/Web/API/Speculation_Rules_API)
- [Safari Technology Preview 254 release notes（WebKit）](https://webkit.org/blog/18420/release-notes-for-safari-technology-preview-254/)
- [Back/forward cache（web.dev）](https://web.dev/articles/bfcache)
- [How Monrif improved engagement and LCP with prerender and bfcache（web.dev）](https://web.dev/case-studies/monrif-cwv)
- [How SPA architectures affect Core Web Vitals（web.dev）](https://web.dev/articles/vitals-spa-faq)
- [Cross-Document View Transitions gotchas（CSS-Tricks）](https://css-tricks.com/cross-document-view-transitions-part-1/)
