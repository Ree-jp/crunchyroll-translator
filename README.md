# Crunchyroll字幕翻訳拡張機能

Crunchyrollの英語字幕を日本語にリアルタイム翻訳するChrome拡張機能です。

## 機能

- Crunchyrollの動画再生時に英語字幕を自動的に検出
- Google Cloud Translation APIを使用してリアルタイム翻訳
- 翻訳結果を元の字幕の下にオレンジ色で表示
- 同じ字幕の重複翻訳を防止

## セットアップ

### 選択肢1: Google Apps Script（無料・推奨）

1. [Google Apps Script](https://script.google.com/)にアクセス
2. 「新しいプロジェクト」をクリック
3. デフォルトのコードを削除し、以下のコードを貼り付け：

```javascript
function doGet(e) {
  var p = e.parameter;
  var translatedText = LanguageApp.translate(p.text, p.source, p.target);
  return ContentService.createTextOutput(translatedText);
}
```

4. プロジェクト名を「Crunchyroll Translator API」などに変更
5. 「デプロイ」→「新しいデプロイ」をクリック
6. 「種類の選択」で「ウェブアプリ」を選択
7. 「アクセスできるユーザー」を「全員」に設定
8. 「デプロイ」をクリック
9. 生成されたURLをコピー（例：`https://script.google.com/macros/s/.../exec`）
10. 拡張機能のポップアップでこのURLを設定

### 選択肢2: Google Cloud Translation API（有料）

1. [Google Cloud Console](https://console.cloud.google.com/)にアクセス
2. 新しいプロジェクトを作成または既存のプロジェクトを選択
3. 「API とサービス」→「ライブラリ」から「Cloud Translation API」を有効化
4. 「API とサービス」→「認証情報」から「APIキー」を作成
5. 拡張機能のポップアップでAPIキーを設定

### 拡張機能のインストール

1. Chromeブラウザで`chrome://extensions`にアクセス
2. 右上の「デベロッパー モード」をオンにする
3. 「パッケージ化されていない拡張機能を読み込む」をクリック
4. このプロジェクトフォルダを選択
5. 拡張機能がインストールされ、ツールバーにアイコンが表示される
6. アイコンをクリックして「設定」タブで翻訳APIを設定

## 使用方法

1. 拡張機能をインストール後、まず設定を行う：
   - 拡張機能アイコンをクリック
   - 「設定」タブでGoogle Apps Script URL または Google Cloud API Keyを設定
   - 「設定を保存」ボタンをクリック

2. [Crunchyroll](https://www.crunchyroll.com/)にアクセス
3. 英語音声・英語字幕の動画を再生
4. 字幕が表示されると、自動的に日本語翻訳が下に表示される
5. 「統計」タブで翻訳使用量を確認可能

## ファイル構成

```
crunchyroll-translator/
├── manifest.json          # 拡張機能の設定ファイル
├── background.js          # 翻訳API処理用サービスワーカー
├── content.js            # Crunchyrollページで実行されるスクリプト
├── popup.html            # 拡張機能アイコンクリック時のポップアップ
├── icons/                # アイコンファイル用ディレクトリ
└── README.md             # このファイル
```

## トラブルシューティング

### 翻訳が表示されない場合

1. **APIキーの確認**: `background.js`のAPIキーが正しく設定されているか確認
2. **API制限**: Google Cloud Translation APIの使用量制限に達していないか確認
3. **DOM構造の変更**: Crunchyrollのページ構造が変更された可能性があります

### デバッグ方法

1. **拡張機能のエラー確認**:
   - `chrome://extensions`で拡張機能の「エラー」をチェック
   
2. **Content Scriptのエラー確認**:
   - Crunchyrollページで右クリック→「検証」→「Console」タブでエラーを確認
   
3. **字幕要素の確認**:
   - 字幕部分を右クリック→「検証」で実際のHTML構造を確認
   - 必要に応じて`content.js`のセレクターを調整

## 注意事項

- Google Cloud Translation APIは有料サービスです（無料枠あり）
- APIキーは安全に管理してください
- Crunchyrollの利用規約に従ってご利用ください
- ページ構造の変更により動作しなくなる可能性があります

## ライセンス

このプロジェクトはMITライセンスの下で公開されています。