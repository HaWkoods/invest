// UI settings only. Never permit model options to override the verified observation context.
const tradeIds=["T-0038","T-0039","T-0040","T-0041","T-0042","T-0043","T-0044","T-0045","T-0011","T-0047","T-0008","T-0010","T-0013","T-0014","A-0002","T-0046","T-0009","T-0012","T-0022","A-0001"];
const bookIds=["T-0006","T-0015","T-0016","T-0017","T-0007","T-0031"];
const tradeKeys=["range_start","range_end","profile_bin_width","rsi_lower","rsi_upper","statistics_window","statistics_lag","statistics_train_count","ar1_diagnostic_max_abs_acf","cusum_reference_multiplier","cusum_threshold_multiplier","ou_train_count","ou_lag","ou_horizon_steps","ou_max_abs_residual_acf","bayes_alpha","bayes_beta","exit_lower","exit_upper","exit_steps","exit_paths","exit_seed"];
const bookKeys=["book_history_ids","book_history_kind","book_history_basis","book_history_segment_start","book_history_segment_end","impact_batch_transitions","impact_train_batches","midpoint_horizon_steps","midpoint_train_snapshots","midpoint_min_state_count"];
function theoryOptions(kind,text){
 if(!["trades","order_book"].includes(kind))throw Error("理論分析の観測種別が未対応です");
 const keys=kind==="trades"?tradeKeys:bookKeys;
 if(typeof text!=="string"||text.length>20000)throw Error("理論設定は20,000文字以内です");
 if(!text.trim())return {};
 let o;try{o=JSON.parse(text)}catch{throw Error("理論設定のJSON形式を確認してください")}
 if(!o||Array.isArray(o)||typeof o!=="object")throw Error("理論設定はJSONオブジェクトで指定してください");
 for(const k of Object.keys(o))if(!keys.includes(k))throw Error("理論設定で指定できない項目: "+k);
 return o;
}
function theoryRequests(kind){return (kind==="order_book"?bookIds:kind==="trades"?tradeIds:[]).slice()}
const labels={"T-0038":"期間VWAP","T-0039":"移動平均","T-0040":"RSI","T-0041":"MACD","T-0042":"ボリンジャーバンド","T-0043":"価格チャネル","T-0044":"相対出来高","T-0045":"価格帯別出来高","T-0011":"変動性","T-0047":"チャートパターン","T-0008":"ランダムウォーク","T-0010":"モメンタム","T-0013":"AR(1)","T-0014":"GARCH","A-0002":"変化点","T-0046":"日中季節性","T-0009":"平均回帰（OU）","T-0012":"ベイズ更新","T-0022":"境界退出","A-0001":"OU適用判定","T-0006":"最良気配・数量加重仲値","T-0015":"深度別板不均衡","T-0016":"注文フロー","T-0017":"条件付き仲値","T-0007":"価格インパクト","T-0031":"指値約定"};
const names={vwap:"期間VWAP",difference:"価格差",relative_difference:"相対乖離",deviation:"乖離率",slope:"SMA変化",crossing:"交差",rsi:"RSI",zone:"閾値位置",macd:"MACD",signal:"シグナル",histogram:"ヒストグラム",position:"バンド位置",z_score:"標準化乖離",band_width:"バンド幅",channel_position:"チャネル位置",distance:"外側への距離",relative_volume:"相対出来高",row_count:"収録行数",volume_profile:"価格帯別出来高",modal_bins:"最大出来高帯",realized_volatility:"実現変動性",atr:"ATR",reversion_rate:"回帰速度",half_life:"半減期",conditional_mean:"条件付き価格平均",parameters:"推定係数",conditional_forecast:"条件付き収益率",spread:"スプレッド",midpoint:"仲値",relative_spread:"相対スプレッド",weighted_midpoint:"数量加重仲値",best_imbalance:"最良気配不均衡",weighted_displacement:"仲値からの変位",imbalance:"深度別不均衡",applicability:"運用診断"};
const categories={below_lower:"下限未満",above_upper:"上限超",within_thresholds:"閾値内",above:"上側",below:"下側",inside:"内側",upper_boundary:"上限上",lower_boundary:"下限上",both_boundaries:"上下限一致",cross_above:"上向き交差",cross_below:"下向き交差",none:"交差なし",candidate:"適用候補"};
const time=t=>t&&Number.isFinite(Date.parse(t))?new Date(t).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}):"時刻不明";
function formatTheory(c,ins){
 const v=c.value,u=c.unit,unit=({"1":"","percent":"%","price":"円","JPY/share":"円","1/time":"/秒","time":"秒","series_unit":ins?.currency&&ins?.quantity_unit?ins.currency+"/"+ins.quantity_unit:"価格","row":"件"})[u]??u??"";
 if(typeof v==="string")return categories[v]??v;
 if(v?.kind==="volume_distribution")return v.bins.length+"価格帯（分布は保存結果へ）";
 if(c.output_id==="modal_bins"&&Array.isArray(v))return v.slice(0,3).map(b=>b.lower.decimal+"〜"+b.upper.decimal+"未満").join("、")+(v.length>3?" 他"+(v.length-3)+"帯":"");
 if(c.output_id==="conditional_forecast"&&v?.value)return (Number(v.value.decimal)*100).toLocaleString("ja-JP",{maximumSignificantDigits:7})+"%（"+v.step_seconds+"秒先）";
 if(c.output_id==="parameters")return "詳細は保存結果へ";
 if(v?.kind==="approximate")return "≈ "+v.number.toLocaleString("ja-JP",{maximumSignificantDigits:7})+(unit?" "+unit:"");
 if(typeof v?.decimal==="string")return (["relative_difference","deviation","relative_spread"].includes(c.output_id)?(Number(v.decimal)*100).toLocaleString("ja-JP",{maximumSignificantDigits:7})+"%":v.decimal+(unit?" "+unit:""));
 return "詳細は保存結果へ";
}
function theorySummary(integration,packet){
 if(!integration?.ok)return {ok:false,message:"理論分析を完了できませんでした。指標の結果は保持しています。詳細は保存結果をご確認ください。",cards:[],held:[]};
 const runs=integration.runs,report=integration.report,cards=[],held=[];
 for(const {run_id,run} of runs)for(const r of run.results){
  const title=labels[r.knowledge_id]??r.knowledge_id;
  if(r.applicability!=="candidate"){held.push({run_id,id:r.knowledge_id,title,status:r.applicability,reasons:r.checks.filter(c=>c.state!=="pass").map(c=>c.reason)});continue}
  const ins=packet.instruments.find(i=>i.id===r.instrument_id),o=packet.observations.find(x=>x.id===run.settings.observation_id),model=r.conclusions.some(c=>c.claim_kind==="conditional_model"),target=r.settings.target_end,range=r.settings.technical_evidence,ou=r.settings.stochastic_evidence?.evidence;
  const context=range?.kind==="range_ticks_v1"?time(range.start)+"〜"+time(range.end)+"（終了排他的）":o?.kind==="order_book"?"板時刻 "+time(o.market_time.value):"終了足 "+time(target);
  const values=r.conclusions.filter(c=>c.quality==="defined").map(c=>({label:names[c.output_id]??c.output_id,text:formatTheory(c,ins)}));
  cards.push({run_id,id:r.knowledge_id,title,context:context+" JST"+(model&&ou?.horizon_steps?" ／ "+ou.horizon_steps+"足先":""),scope:r.conclusions.some(c=>c.scope==="observed_rows")?"収録行のみ":model?"条件付きモデル・予測性能未検証":"指定観測の記述",values,missing:r.conclusions.filter(c=>c.quality!=="defined").map(c=>names[c.output_id]??c.output_id)});
 }
 const violations=report.identities.flatMap(r=>r.checks.filter(c=>c.state==="fail")),contrasts=report.model_comparisons.filter(x=>x.forecast_contrast.state==="different_direction");
 return {ok:true,cards,held,violations,contrasts:contrasts.length,overlap:report.shared_evidence.shared_observations.length>0||report.shared_evidence.shared_sources.length>0,notice:violations.length?"整合性検査で不一致。理論帰結を利用しないでください。":"適用候補は売買推奨・予測性能の確認ではありません。"};
}
export {theoryOptions,theoryRequests,theorySummary};
