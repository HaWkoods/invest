# 投資理論

投資戦略分析アプリを先行する教育・研究プロジェクト。既存の学習サイトと共通知識基盤を維持する。

- [共通作業指示（ChatGPT・開発エージェント）](AGENTS.md)
- [制作規約](docs/production-rules.md)
- [詳細目次・知識台帳](docs/data/catalog.json)
- [学習サイト開発仕様](docs/development.md)
- [分析アプリ開発計画](docs/app-roadmap.md)
- [市場特徴量の数学的形式化](docs/feature-formalization.md)
- [市場特徴量の初期定義台帳](docs/feature-definitions.md)
- [ティック時間足生成モジュール](docs/tick-aggregation.md)

ローカル閲覧: `python -m http.server 8000 --directory docs` → http://localhost:8000/ 。ファイルを直接開かずHTTP経由で閲覧する。

検査: `python -m pip install jsonschema` の後 `python scripts/validate.py`。公開: Settings → Pages → Deploy from a branch → main /docs → Save。公開URLは設定・デプロイ後に確認する。

- [派生データ・厳密算術・特徴量エンジン](docs/feature-engine.md)

- [基礎特徴量](docs/basic-features.md)

- [窓統計量・複合指標](docs/window-features.md)

- [Webアプリ統合](docs/app-integration.md)

- [第3段階の投資理論候補台帳](docs/theory-catalog.md)

- [理論適用の数学的形式化](docs/theory-formalization.md)
