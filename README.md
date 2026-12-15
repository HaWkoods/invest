# 投資理論

日本株の日中取引を対象に、リスクと費用を考慮して戦略を比較し、見送りを含む判断を検証する。

[監視・模擬売買デモ](https://hawkoods.github.io/invest/desk/) · [戦略比較](https://hawkoods.github.io/invest/desk/review.html) · [歩み値の過去検証](https://hawkoods.github.io/invest/replay/) · [ファイル分析](https://hawkoods.github.io/invest/app/) · [学習サイト](https://hawkoods.github.io/invest/)

「歩み値の過去検証」では、利用権限のある歩み値CSVと任意の日足CSVをブラウザ内で読み込み、銘柄ごとに戦略候補と過去の成績を比較できる。CSVや銘柄設定の送信・自動保存は行わない。「架空データで試す」からも操作を確認できる。

公開デモは架空相場のみで動作する。実市場の予測性能・収益性は未検証。本人のPCで使う証券API連携部分、認証情報、受信データ、本人の取引情報は公開しない。自動発注なし。

- [デモの操作と計算仕様](docs/desk-design.md)
- [6つの戦略条件と見送りの比較、時系列分割、専用CSV](docs/strategy-review.md)

- [共通作業指示（ChatGPT・開発エージェント）](AGENTS.md)
- [制作規約](docs/production-rules.md)
- [詳細目次・知識台帳](docs/data/catalog.json)
- [学習サイト開発仕様](docs/development.md)
- [分析アプリ開発計画](docs/app-roadmap.md)
- [市場特徴量の数学的形式化](docs/feature-formalization.md)
- [市場特徴量の初期定義台帳](docs/feature-definitions.md)
- [ティック時間足生成モジュール](docs/tick-aggregation.md)

ローカル閲覧: `python -m http.server 8000 --bind 127.0.0.1 --directory docs` → http://127.0.0.1:8000/desk/ 。ファイルを直接開かずHTTP経由で閲覧する。

検査: `python -m pip install jsonschema` の後 `python scripts/validate.py`。Node.js で `node --test scripts/test-*.mjs` を実行する。公開元は main の docs ディレクトリ。

- [派生データ・厳密算術・特徴量エンジン](docs/feature-engine.md)

- [基礎特徴量](docs/basic-features.md)

- [窓統計量・複合指標](docs/window-features.md)

- [Webアプリ統合](docs/app-integration.md)

- [第3段階の投資理論候補台帳](docs/theory-catalog.md)

- [理論適用の数学的形式化](docs/theory-formalization.md)
