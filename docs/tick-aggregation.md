# ティック時間足生成 v0.1.1（工程2.1–2.2）
2026-12-10。数学的仕様は [feature-formalization.md](feature-formalization.md) §3–6。観測スキーマv0.1の検査に合格したパケットを対象とする独立ES module `docs/app/tick-aggregation.mjs` を実装。観測を変更しない。派生スキーマ初期版は工程2.2で制定。
## API
`aggregateTicks(packet, settings)`。settingsは observation_id（単一trades観測）、interval_seconds（正整数、最大86400）、segments（start/end、basis:明示した区間の根拠、任意id）、time_precision:"second"、time_basis（原資料で確認した精度・秒の切捨て表示の根拠）、mode（exploratory既定 / point_in_time）、analysis_as_of（既定packet.analysis_as_of）、coverage_ranges（既定[]、start/end/basis、全件収録が別途確認された範囲）、input_packet_ref（任意の原本参照）。
segmentsは明示指定のJST日付内非重複区間。実市場の取引カレンダーや取引所の時刻規則は未搭載。正確な取引時間や収録完全性は資料・設定で確認する。全件収録は元観測のcoverage=full と確認済み範囲の両方を要求し、未知時刻行がある場合は保留。通常のCSVではunknownとなり、観測行に対する値のみを出力する。
秒精度は [表示秒, 表示秒+1秒) とする。境界は整数秒のみ。同一秒内は未順序、sequence_id から順序を推測しない。小数秒・時刻不明・概算時刻は割当不能として保持。時刻不明がある場合point_in_timeは拒否する。point_in_timeでは利用可能時刻・観測時刻範囲・全行時刻範囲を基準時刻で確認する。exploratoryの結果は売買時点検証用ではない。
## 出力
barsには空区間も含め、elapsed / coverage / observed_row_count / market_trade_presence / value_scope を分離。各フィールドにvalue / quality / reasonsを付す。OHLC、出来高、売買代金、約定数、VWAP。始値終値の候補集合はdiagnostics。数量0の行を含む区間は実約定確認まで全統計を保留する。数量欠測でも価格の明瞭な行は価格統計に使える。未知価格でも出来高は数量が全て確定すれば計算可。確認された完全収録かつ終了済みの空区間のみ出来高・売買代金・件数0。その他の空区間はnull。終了時刻と次区間開始が一致する場合は右区間、その他の区間終了時刻はboundary_events（種別未分類）、範囲外・時刻不明行はunassigned_rows。各行位置を保持し、全行が一度だけ計上されたか検査。複数観測を自動合成しない。
価格・数量・売買代金はBigIntで正確に計算し十進文字列で出力。VWAPは既約分数の分子分母（文字列）と小数点以下12桁までの四捨五入表示。すべての出力はJSON直列化可能。
## 試験
`node scripts/test-tick-aggregation.mjs`（Node 18以降）。同一関数と同一テストを開発時JS環境で実行して 33 件通過。保存されたNodeスクリプトの実環境実行、実データ統合、ブラウザ接続、実取引カレンダー、負荷試験は未確認。架空入力例: `examples/tick-aggregation.synthetic.json`。入力validatorは別途先に実行する。API直接呼出の設定検査は行うが汎用観測バリデータの代用ではない。
## 未対応
分・小数秒精度、明示的な約定順序保証付きの順序復元、一般の半順序・境界横断の時刻範囲、複数観測の統合、実取引カレンダー、取引区間内オークション種別の識別、派生スキーマ、画面接続、永続保存。最大10万足/呼出。定義・実装・実証の状態は独立とする。


工程2.2でVWAPを共通有理数算術へ移行。既存33ケースを開発時JS環境で再検査し通過。