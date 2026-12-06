# Plan: P7C アイコンの外部 sprite 化とコードハイライトのトークン化

デザイン磨き込みロードマップ（`2026-10-19_design-refinement-roadmap.md`）の P7 の 3 本目で、P7 の最後の PR。7A（#311）と 7B（#313）の次。

## Background

- 対象の監査 ID：
  - P-06：アイコンの SVG 一式を、全ページにインラインで埋め込んでいる
  - L-07：Chroma のインラインの style で、テーマのトークンが効かない
- 2026-12-06 にユーザーと決めたこと：
  - コードブロックは、ライトモードでもダークモードでも暗いままにする。今の native に近い配色を保ち、コントラスト比を 4.5:1 以上にそろえる。
  - アイコンは、指紋付きの外部 sprite ファイルにする。

## Current structure

棚卸し（2026-12-06、main = f554939）：

- **アイコン**
  - `baseof.html` が `molecules/icons.html` を呼び、`assets/icons/*.svg`（13 個、合計 6.2KB）をそのまま body に出している。
  - 記事ページで測ると、gzip 後で 1.8KB あり、HTML（5.6KB）の約 1/3 を占めていた。
  - 参照する側は `atoms/icon.html` の `<use href="#icon-x">`。
- **コードハイライト**
  - hodalog は `style: native` で、`noClasses` は既定の true。
  - Chroma が `<pre>` と `<span>` にインラインの style を付けるので、`--pochi-code-bg` などのトークンが上書きされていた。
  - native の色には、背景との比が 4.5:1 に届かないものがある。例：数値 `#3677a9` は 3.35、行番号 `#686868` は 2.89、削除行 `#d22323` は 3.07。
  - その結果、スタイルガイドで axe の color-contrast が 9 件ずつ（ライト・ダーク）残っていた。

## Design policy

### アイコン

- `atoms/icon_sprite.html` が、各ファイルから `<symbol>` だけを抜き出して 1 つの SVG にまとめる。そのあと minify と fingerprint をかけ、リソースとして返す。
- `atoms/icon.html` は `<use href="/icons/sprite.min.<hash>.svg#icon-x">` を出す。`molecules/icons.html` は削除した。
- はてなブックマークのアイコンが使う CSS 変数（`--pochi-hatena-*`）は、`<use>` から継承するので、外部ファイルでも効く。
- preload はしない。アイコンの大きさは CSS で決まっているので、遅れて出てもずれない。

### コードハイライト

トークン：

- `--pochi-syntax-*` を `tokens.css` に足した。
- native の色のうち 4.5:1 に届かないものだけ、oklch で色相を保ったまま明るくした。
- 基準にした背景は、ハイライト行の背景（`--pochi-syntax-hl-bg`、`--pochi-code-bg` より明るい）。ここで 4.5:1 を満たせば、コードブロック全体で満たす。
- `scripts/contrast-pairs.json` で、16 色すべてを判定する。

CSS：

- `components/syntax.css` で、Chroma のクラスをトークンに対応させた。bold・italic・underline は native に合わせた。
- native のインラインの style にあった `tab-size: 4` と `text-size-adjust: none` も、ここで持つ。

設定：

- example_site を `noClasses = false` にした。
- サイト側（hodalog）は、取り込み PR で `noClasses: false` にして、`style: native` を消す。
- 設定を変えないサイトは、今までどおりインラインの style で表示される。

## Implementation steps

1. `tests/e2e/f-24-icons-syntax.spec.js` を先に書き、今のコードで 2 本とも落ちることを確かめた。
2. sprite を作る partial を足し、icon partial を切り替えた。
3. syntax のトークン、`syntax.css`、コントラストのペア、example_site の設定を足した。
4. スタイルガイドの color-contrast が 9 件から 0 件になったので、`tests/a11y/known-violations.json` を空にした。
5. README に「Code highlighting」の節を足した。

## Validation

- `npm run lint`（コントラストの判定を含む）、`npm run lint:html`、`npm run e2e`、`npm run a11y`、`npm run vrt`、`npm run lighthouse`
- hodalog を `noClasses=false` にして、コードの多い記事のコードブロックを撮り、native と比べた。違うのは、明るくした行番号などの色だけだった。
- 取り込み PR の CF Pages プレビューで確かめること：
  - Safari と iOS でアイコンが出るか
  - コードブロックの見た目

## Decisions

- 2026-12-06：コードブロックは両モードとも暗いまま。native の色を、4.5:1 を満たすところまで明るくする。
- 2026-12-06：アイコンは外部 sprite にし、preload はしない。
