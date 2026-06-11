# BOOTH リピーターバッジ

- [Chrome Web Store](https://chromewebstore.google.com/detail/fbmmflnielmhljhkpahdphlpiibdjepf)
- [Firefox Add-ons](https://addons.mozilla.org/ja/firefox/addon/booth-repeat-badge/)

BOOTHのショップ管理画面の注文一覧で、リピーター購入者の注文カードに「リピーター」ラベルを追加するChrome / Firefox向けWebExtensions拡張です。

## 検証済み

- Chrome / Brave
- Firefox / Zen
- `https://manage.booth.pm/orders`

## 機能

- 注文一覧の赤い「支払済み」ラベルの右側に、緑の「リピーター」ラベルを表示
- 未判定の注文だけを注文詳細ページから確認
- 判定結果をローカルキャッシュ
- 同時アクセス数を低く抑えたバックグラウンド判定
- ポップアップから以下を操作
  - 現在の注文一覧で未判定注文を取得
  - 自動取得のオン / オフ
  - 新規バッジ表示のオン / オフ
  - キャッシュ削除

## 動作例

### 注文一覧

![注文一覧でリピーターラベルを表示](docs/images/top.png)

### ポップアップ

![拡張機能のポップアップ](docs/images/popup.png)

## 保存する情報

- 注文番号
- 購入者注文一覧URLから生成したユーザー識別コード
- リピーター判定結果
- 最終確認日時
- 判定に必要な最小限の補助情報

ログイン情報、Cookie、セッション情報、CSRF token、購入者の個人情報、住所、氏名、電話番号、メールアドレス、不要な商品詳細は保存しません。

## インストール

### Chrome / Brave

1. `chrome://extensions` を開く
2. 「デベロッパーモード」を有効化
3. 「パッケージ化されていない拡張機能を読み込む」からこのディレクトリを選択

### Firefox / Zen

1. `about:debugging#/runtime/this-firefox` を開く
2. `npm run build:firefox` を実行する
3. 「一時的なアドオンを読み込む」から `dist/firefox/manifest.json` を選択

## 開発

依存ライブラリは使っていません。検証はまず構文チェックを実行します。

```sh
npm run check
```

Firefox / Zen向けの一時アドオンを生成する場合:

```sh
npm run build:firefox
```

詳細仕様は [docs/spec.md](docs/spec.md)、プライバシーポリシー用説明文は [docs/privacy-policy.md](docs/privacy-policy.md) を参照してください。

## ライセンス

MIT License
