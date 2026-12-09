# 工程2.2 派生データ・厳密算術・特徴量エンジン v0.1
2026-12-10。観測Schema v0.1は変更しない。観測と派生値を分離する。
## 数値計算
arithmetic.mjs は BigInt の既約有理数 (n,d), d>0 を内部表現とする。十進文字列の正確な変換、加減乗除、比較、絶対値、和、平均を実装。ゼロ分母を拒否。JSON化は分子・分母の文字列と表示用十進数。丸めは指定小数桁へのhalf_up（負数の中点は絶対値を大きくする）。表示文字列から再計算せず分子・分母を利用する。sqrt/log等の近似演算は2.3以降に誤差規約とともに追加する。巨大な有理数の計算量制限・負荷検査は後続。時間足生成v0.1.1ではVWAPを共通算術に移行し他の整数集計は既存実装を維持。
## 依存レジストリ
feature-registry.mjs に定義台帳の30 IDを登録。feature_id、definition_version、dependencies、value_kind、statusを保持。planFeatures は未要求部分も含む未知ID・重複ID・循環を拒否し、必要ノードを依存順に一度だけ計画する。定義レベルのDAGであり、窓長の異なる実行インスタンス（例MACD fast/slow/signal）や引数束縛は2.4で設計する。未実装IDは NOT_IMPLEMENTED を返し、予測値を捏造しない。
## 派生結果
derived-feature.schema.json (Draft 2020-12)。個別結果単位で、ID、定義版・実装版、元パケット参照、銘柄、情報源、観測ID、依存結果ID、設定、期間、利用可能時刻、分析基準、品質、範囲、単位、理由、仮定を保持。現在の値型は正確な有理数、scalar_series（各区間の品質・範囲・元行番号を保持）、bar_series（2.1の詳細出力を包む）、null。複合指標・分布等の型は後続拡張。defined は系列容器が生成できたことを表し、全点が定義済み・市場全体を網羅することを意味しない。系列上位のcoverageはunknown、scopeはotherとし、各点で確認する。探索モードを実時間の売買検証に使用しない。
derived-validator.mjs は当該スキーマの使用キーワードだけを検査する限定実装。既約分数と丸め整合性、時刻順、行の重複と件数、基本来歴も検査。汎用JSON Schemaバリデータではなく、全ての金融的制約・参照整合性・厳密な日時検証を保証しない。
## 実行API
runFeatures(packet, observationSchema, settings, requests)。観測validatorを先に呼ぶ。settingsは2.1の設定に input_packet_ref（呼出元が付与する非空の原本参照）を必須とする。現段階でハッシュの自動計算・照合はせず、result_idは一回の実行内のID。単一trades観測・単一設定のみに対応し、板・日足用の独立入力コンテキストは2.3以降。bar.ohlcv、trade.count、trade.turnover、trade.vwap を接続。後3者は生成した足の値を正確な有理数へ変換し、区間ごとの欠測理由・完全性・scopeを伝播する。未定義依存は DEPENDENCY_UNAVAILABLE。okは実行計画が処理されたことのみを表し、各結果qualityを別途確認する。返却結果はvalidateDerivedで検査可能（UIへの自動接続は後続）。複数銘柄、異なる設定、履歴の統合を無断で行わない。
## 検査
node scripts/test-feature-engine.mjs / node scripts/test-tick-aggregation.mjs（Node 18以降）。開発時JavaScript環境で新規32件、既存33件を同じ関数とテスト内容で通過。保存済みNodeスクリプトそのものの実行、標準Schemaバリデータとの照合、独立査読、実データ・ブラウザ・負荷検証は未実施。スキーマと実装の拡張に伴う版管理を続ける。


## 工程2.3の拡張
[基礎特徴量](basic-features.md) を参照。近似値型・単一板観測コンテキスト・時系列基本量を追加。上記2.2時点の記述は履歴。

## 工程2.4の拡張
[窓統計量・複合指標](window-features.md) を参照。MACDのEMA設定別実行インスタンス、構成要素別派生結果形式を追加。

## 工程2.5
[Webアプリ統合](app-integration.md)。設定・元パケットハッシュ・派生結果を保存し、観測結果と分離。row_rangesによる来歴圧縮は任意設定。