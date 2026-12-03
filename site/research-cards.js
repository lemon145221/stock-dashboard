/* Independent B2 research views. Pure rendering; never changes a strategy or ledger. */
((global) => {
  "use strict";
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const num = value => typeof value === "number" && Number.isFinite(value) ? value.toFixed(2) : "—";
  const pct = value => typeof value === "number" && Number.isFinite(value) ? `${value > 0 ? "+" : ""}${num(value)}%` : "—";
  const clock = value => value ? String(value).replace("T"," ").replace(/\+08:00$/,"") : "待核实";
  const names = {Technical:"技术视角 · Codex", Fundamental:"基本面视角 · Codex", CapitalSupply:"资金与供应 · Codex", ThemeCatalyst:"题材与催化 · Codex", BearRedTeam:"逆向空头 · Neon"};
  const redNames = {verified_deducted_loss:"已核实扣非亏损",massive_unlock_90d:"近期巨额解禁",investigation_or_major_violation:"立案 / 重大违规",consecutive_illiquid_flat:"连续无量一字",theme_without_fundamental_verification:"纯题材缺基本面验证"};
  const stateNames = {pass:"已核实通过",fail:"硬失败",pending:"待核实"};
  const trackNames={f_strategy_ref:"原 F 热门轨",volume_breakout:"放量强势启动轨",robust:"稳健底仓轨"};
  const presetNames={shrink_pullback:"趋势缩量回踩",momentum_quality:"趋势质量",low_vol_quality:"低波稳健防御",volume_breakout:"放量强势启动",f_strategy_ref:"原 F 参考"};
  const trackIds = presets => [presets?.includes("f_strategy_ref")?"f_strategy_ref":null,presets?.includes("volume_breakout")?"volume_breakout":null,presets?.some(p=>["shrink_pullback","momentum_quality","low_vol_quality"].includes(p))?"robust":null].filter(Boolean);
  const tracks = presets => trackIds(presets).map(k=>trackNames[k]).join(" / ");
  const tag = (state,label) => `<span class="r-tag b2-${state === "fail" ? "fail" : state === "pass" ? "pass" : "pending"}">${esc(label || stateNames[state] || state)}</span>`;
  const list = values => `<ul>${(Array.isArray(values) ? values : []).map(v => `<li>${esc(v)}</li>`).join("")}</ul>`;
  const empty = value => `<div class="r-empty">${esc(value)}</div>`;
  const table = (headers,rows) => `<div class="tbl-wrap"><table class="r-table"><thead><tr>${headers.map(v=>`<th>${esc(v)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
  const live = (symbol,price,time) => `<span class="rt-reference" data-quote-role="decision" data-quote-symbol="${esc(symbol)}" data-frozen-price="${typeof price === "number" ? price : ""}" data-frozen-at="${esc(time || "")}"><span class="rt-frozen">${price == null ? "冻结收盘价未提供" : "已冻结审计快照 " + num(price) + " 元"}</span><span class="rt-current">实时参考未启用</span></span>`;

  function evidence(values) {
    return (values || []).map(v => `<li>${esc(v.statement)}<br><span class="r-small">证据 ${esc(v.evidence_id)} · 原值 ${esc(JSON.stringify(v.observed_value))}<br>来源：${/^https:\/\//.test(v.source || "") ? `<a href="${esc(v.source)}" target="_blank" rel="noopener noreferrer">${esc(v.source)}</a>` : esc(v.source || "待补齐")}</span></li>`).join("");
  }
  function selectionDetails(card) {
    const rationale=card.codex_selection_rationale, summaries=rationale?.analyst_summaries || {};
    const matched=rationale?.matched_presets || (card.preset_source || []).map(p=>({name:presetNames[p] || p,track_name:tracks([p])}));
    const facts=rationale?.technical_facts || [];
    const originalFacts=facts.length ? table(["粗筛核心指标","已核验原值","来源 / 可用时间"],facts.map(f=>`<tr><td>${esc(f.label)}</td><td class="b14-original-value">${esc(JSON.stringify(f.value))}${f.unit ? ` ${esc(f.unit)}` : ""}</td><td class="b14-source">${esc(f.source)}<br>${esc(clock(f.available_at))}</td></tr>`).join("")) : empty("历史卡片未保存独立技术事实列表；原技术排名仍在上方保留。");
    const analysts=Object.keys(names).filter(k=>k!=="BearRedTeam").map(key=>{const v=summaries[key] || card.analyst_views?.[key];return `<div class="b14-analyst"><h5>${esc(names[key])} · ${esc(v?.stance || "待核实")} / ${esc(v?.confidence || "待核实")}</h5><p class="b14-full-text">${esc(v?.summary || "历史卡片未保存该视角摘要。")}</p><ul>${evidence(card.analyst_views?.[key]?.key_evidence)}</ul></div>`;}).join("");
    return `<section class="b14-section" data-card-section="codex-rationale"><h4>① Codex 选股原因</h4><div class="b14-preset-tags">${matched.map(p=>`<span class="r-tag">${esc(p.name)} · ${esc(p.track_name)}</span>`).join("")}</div><h5>完整入选理由</h5>${rationale ? `<p class="b14-full-text">${esc(rationale.triage_reason)}</p><ul>${evidence(rationale.triage_key_evidence)}</ul>` : empty("历史卡片未保存独立入选理由；保留原预设与分析师观点，不追填当时理由。")}${originalFacts}<div class="b14-analyst-grid">${analysts}</div></section>`;
  }
  function executionDetails(card,prices) {
    const plan=card.execution_plan, entry=plan?.entry_plan, exit=plan?.exit_plan, phase=card.phase_decision || {};
    const entryText=entry ? `<h5>观察窗口</h5><p class="b14-full-text">${esc(entry.watch_window)}</p><div class="b14-condition-grid"><div><h5>进场触发条件</h5>${list(entry.entry_triggers)}</div><div><h5>禁止进场 / 放弃条件</h5>${list(entry.abort_conditions)}</div></div><h5>资料完整度与 T+1 参与节奏</h5><p class="b14-full-text">${esc(entry.position_note)}</p>` : `${empty("历史卡片未保存新版进场方案，以下仅保留原次日检查清单。")}<h5>竞价观察</h5>${list(phase.next_day_auction_watch)}<h5>开盘 30 分钟检查</h5>${list(phase.opening_30min_checklist)}`;
    const exitText=exit ? `<div class="b14-three-columns"><div><h5>止盈兑现时机</h5>${list(exit.take_profit_triggers)}</div><div><h5>结构破位止损</h5>${list(exit.stop_loss_triggers)}</div><div><h5>时间 / 事件强制退场</h5>${list(exit.time_or_event_exit)}</div></div>` : empty("历史卡片未保存新版退场方案；原有证伪退出条件保留在三情景推演中。");
    return `<section class="b14-section" data-card-section="entry-plan"><h4>③ 进场时机与条件</h4>${prices}${entryText}</section><section class="b14-section" data-card-section="exit-plan"><h4>④ 退场时机与条件</h4>${exitText}<p class="r-small">以上为可观察的研究条件，不确认委托或成交；A股 T+1，退出仍受交易日、停牌及实际持仓约束。</p></section>`;
  }
  function decision(card) {
    const rank=card.technical_rank_snapshot || {}, price=card.price_reference, assessment=card.info_richness_assessment || {};
    const missing=[...new Set([...(assessment.missing_groups || []),...Object.values(card.analyst_views || {}).flatMap(v=>v.missing_fields || [])])];
    const views=Object.entries(names).map(([key,label])=>{const v=card.analyst_views?.[key];return `<details class="r-learning"><summary>${esc(label)} · ${esc(v?.stance || "缺少观点")} / ${esc(v?.confidence || "待核实")}</summary><p>${esc(v?.summary || "尚无已冻结的观点记录。")}</p><ul>${evidence(v?.key_evidence)}</ul><p class="r-small">缺项：${esc((v?.missing_fields || []).join("、") || "本视角未列出额外缺项")}</p></details>`;}).join("");
    const red=Object.entries(redNames).map(([key,label])=>{const c=card.red_line_checks?.[key];return `<tr><td>${esc(label)}</td><td>${tag(c?.status || "pending")}</td><td class="r-reason">${esc(c?.rationale || "缺少证据")}</td></tr>`;}).join("");
    const scenarios=Object.entries(card.scenarios || {}).map(([name,s])=>`<div class="b14-scenario"><h5>${esc(name)}</h5><b>触发条件</b>${list(s.trigger_conditions)}<b>价格路径推演</b><p class="b14-full-text">${esc(s.price_path)}</p><b>证伪 / 退出条件</b>${list(s.falsification_exit)}</div>`).join("");
    const phase=card.phase_decision || {}, syn=card.strategy_synthesis || {};
    const prices=price ? `<div class="r-note">只读技术计划 · ${esc(price.reference_status || "历史参考")} · 已冻结审计快照</div><div class="r-price-grid"><div><span>原买入参考区间</span><b>${num(price.buy_low)}–${num(price.buy_high)}</b></div><div><span>原止损参考</span><b>${num(price.stop_loss)}</b></div><div><span>原止盈参考</span><b>${num(price.take_profit_1)} / ${num(price.take_profit_2)}</b></div></div><p class="r-small">${esc(price.t_plus_one_notice)}<br>原有效期 ${esc(clock(price.valid_from))} 至 ${esc(clock(price.entry_expires_at))}；最早可卖日期 ${esc(price.earliest_sell_date)}。触价不确认成交。</p>` : `<div class="r-note">暂无本地技术计划价位，以下方量价与均线触发条件为准。A股 T+1：当日买入最早下一交易日卖出；本卡不生成买卖价位。</div>`;
    const bear=card.analyst_views?.BearRedTeam;
    return `<article class="card b2-decision"><div class="r-toolbar"><h3>${esc(card.name)} <small class="r-muted">${esc(card.symbol)}</small></h3>${tag(card.action_bias === "回避" ? "fail" : "pending",card.action_bias)}<span class="r-tag ${card.info_richness_grade === "C" ? "b2-grade-c" : ""}">信息等级 ${esc(card.info_richness_grade)}</span></div>
      ${card.info_richness_grade === "C" ? `<div class="r-note warn"><b>C 级 · 主要资料缺项，等待核实</b><br>${esc(missing.join("、") || "请查看各视角缺项。")}</div>` : ""}
      <p><b>${esc(tracks(card.preset_source))}</b></p><p class="r-small">分析截止 ${esc(clock(card.as_of))} · 粗筛预设 ${esc((card.preset_source || []).map(p=>presetNames[p] || p).join(" / "))} · 技术数据 ${esc(rank.technical_data_date || "待补齐")}${rank.f_reference ? ` · 原F快照 ${esc(rank.f_reference.trade_date || "待核实")}（${rank.f_reference.status === "stale" ? "陈旧历史引用":"只读引用"}）` : ""}</p>
      ${table(["独立技术预设","原分位排名","原技术分位分"],Object.entries(rank.profiles || {}).map(([name,p])=>`<tr><td>${esc(presetNames[name] || name)}</td><td>${esc(p.rank ?? "—")}</td><td>${num(p.rank_score)}</td></tr>`).join(""))}<p class="r-small">技术排序与 AI 观点分别保留，不混算。</p>
      ${live(card.symbol,price?.quote_price ?? null,card.as_of)}${selectionDetails(card)}
      <section class="b14-section" data-card-section="scenarios"><h4>② 走势预测（乐观 / 基准 / 悲观）</h4><div class="b14-three-columns">${scenarios || empty("历史卡片未提供三情景推演。")}</div></section>
      ${executionDetails(card,prices)}<section class="b14-section" data-card-section="bear-review"><h4>⑤ 独立空头与红线提示</h4><p><b>${esc(names.BearRedTeam)} · ${esc(bear?.stance || "待终审")} / ${esc(bear?.confidence || "待核实")}</b></p><p class="b14-full-text">${esc(bear?.summary || "尚无独立空头冻结观点。")}</p><ul>${evidence(bear?.key_evidence)}</ul><h4>五项红线核查</h4>${table(["项目","状态","原说明"],red)}</section>
      <h4>三个具体失败场景</h4>${(card.three_failure_scenarios || []).map((s,i)=>`<details class="r-learning"><summary>失败场景 ${i+1} · ${esc(s.trigger_event)}</summary><p><b>损失机制：</b>${esc(s.loss_mechanism)}</p><p><b>可观察信号：</b>${esc(s.observable_signal)}</p><p><b>应对：</b>${esc(s.mitigation)}</p></details>`).join("")}
      <h4>次日检查清单</h4><b>竞价要点</b>${list(phase.next_day_auction_watch)}<b>开盘 30 分钟</b>${list(phase.opening_30min_checklist)}
      <p>下次复核：${esc(clock(phase.next_review_at))}</p><div class="r-note">新闻采集状态：${esc(phase.empty_news_disclosure?.status || "pending")} · ${esc(phase.empty_news_disclosure?.disclosure || "新闻尚未采集，待核实。")}</div>
      <h4>五位分析师独立观点 · 冲突 ${esc(syn.conflict_level || "待核实")}</h4>
      <p class="r-small">看多 ${esc((syn.bullish_analysts || []).join("、") || "无")} · 看空 ${esc((syn.bearish_analysts || []).join("、") || "无")}</p>${list(syn.core_conflicts)}${views}</article>`;
  }
  function funnel(data) {
    const f=data.research_funnel || {}, rows=f.candidates || [];
    return `<div class="card"><h3>独立本地粗筛候选</h3><p class="r-small">技术日期 ${esc(f.technical_data_date || "待补齐")} · ${esc(f.note || "未完成双模型终审，粗筛不等于买入名单。")}</p>${rows.length ? table(["股票","研究身份","所属预设"],rows.map(r=>`<tr><td>${esc(r.name)}<span class="r-symbol">${esc(r.symbol)}</span></td><td>${tag("pending","待终审 / 待核实")}</td><td>${esc(Object.keys(r.profiles || {}).join(" / "))}</td></tr>`).join("")) : empty("暂无可用粗筛快照。")}</div>`;
  }
  function postmortem(data) {
    const p=data.research_postmortem || {}, rows=p.summary || [];
    const labels={analyst:"分析师",action_bias:"最终偏向",info_grade:"信息等级",track:"独立轨道",preset:"独立预设"};
    return `<div class="card"><h3>T+1 / T+3 / T+5 独立事后复盘</h3><p class="r-small">${esc(p.message || "暂无已成熟复盘样本。只记录行情，不确认成交或账户收益。")} 统计截至 ${esc(clock(p.as_of))}</p>${rows.length ? table(["分组","对象 / 观点","窗口","完整 / 待补","平均收盘涨跌","平均最高涨幅","平均收盘回撤","方向准确率"],rows.map(r=>`<tr><td>${esc(labels[r.group] || r.group)}</td><td>${esc(r.group==="track"?(trackNames[r.name] || r.name):r.group==="preset"?(presetNames[r.name] || r.name):(names[r.name] || r.name))} ${esc(r.stance || "")}</td><td>${esc(r.horizon)}</td><td>${esc(r.observed)} / ${esc(r.pending)}</td><td>${pct(r.mean_close_return_pct)}</td><td>${pct(r.mean_max_gain_pct)}</td><td>${pct(r.mean_max_drawdown_pct)}</td><td>${r.directional_accuracy == null ? "—" : pct(r.directional_accuracy*100)+` (${r.directional_correct}/${r.directional_evaluable})`}</td></tr>`).join("")) : empty("暂无已完成 T+1/T+3/T+5 的有效样本。")}<p class="r-small">按各日最新有效修订统计，以实际冻结日期后的交易日计数；最大回撤按逐日收盘价计算，不推定日内高低点先后顺序；中性观点不计方向准确率，平盘不算看多/看空命中。行情表现不是策略收益，不自动调整参数。</p></div>`;
  }
  function pendingStage(data) {
    const f=data.research_f_reference || {},stage=data.research_codex_stage || {},seats=f.seats || [],reports=stage.reports || [];
    const source=`<div class="card"><h3>原 F 热门轨（独立 4 席） · 只读来源</h3><p class="r-small">原 F 快照 ${esc(f.trade_date || "待补齐")} · ${esc(f.note || "仅读取已导出信号，不重算原F策略。")}</p>${f.status === "stale" ? `<div class="r-note warn">原 F 快照早于研究日；历史待执行信号不作为当前买入指令。</div>` : ""}${seats.length ? table(["股票","原生优先级","来源身份"],seats.map(r=>`<tr><td>${esc(r.name)}<span class="r-symbol">${esc(r.symbol)}</span>${live(r.symbol,null,f.trade_date)}</td><td>${esc(r.reference_rank)}</td><td>${esc(r.origin)}</td></tr>`).join("")) : empty("原F既有快照不足，不补足席位。")}</div>`;
    const draft=reports.length ? `<div class="card"><h3>Codex 多轨会诊进度 · 待 Neon 终审</h3><div class="r-note warn">${esc(stage.message)}</div><p class="r-small">研究日 ${esc(stage.day)} · 资料截止 ${esc(clock(stage.as_of))}</p>${reports.map(r=>`<details class="r-learning"><summary>${esc(r.name)} ${esc(r.symbol)} · ${esc(tracks(r.preset_source))}</summary>${live(r.symbol,null,stage.as_of)}${Object.entries(r.analyst_views || {}).map(([key,v])=>`<h4>${esc(names[key] || key)} · ${esc(v.stance)} / ${esc(v.confidence)}</h4><p>${esc(v.summary)}</p><ul>${evidence(v.key_evidence)}</ul>`).join("")}<p class="r-small">尚无Neon空头终审、最终行动偏向或冻结价位；不认定买卖。</p></details>`).join("")}</div>` : "";
    return source+draft;
  }
  function render(data) {
    const r=data.research_cards || {}, cards=r.cards || [];
    const grouped=["f_strategy_ref","volume_breakout","robust"].map(track=>{const rows=cards.filter(c=>trackIds(c.preset_source)[0]===track);return rows.length ? `<h3>${trackNames[track]}</h3>${rows.map(decision).join("")}` : "";}).join("");
    return `<section class="b2-research-cards" aria-label="独立双模型决策与复盘"><div class="card"><h2>双模型终审决策卡 · 独立研究</h2><p class="r-small">已冻结审计快照与浏览器实时参考分开展示；本区不覆盖原 F、Growdu、技术计划或滚动统计基线。</p>${cards.length ? `<p>冻结日 ${esc(r.day)} · 修订 ${esc(r.revision)} · ${esc(clock(r.frozen_at))}</p>${r.is_today === false ? `<div class="r-note warn">当日待完成双模型终审冻结，以下是最近的历史审计卡片。</div>` : ""}` : empty("待完成双模型终审冻结")}${(r.validation_warnings || []).length ? `<details class="r-learning"><summary>校验与冻结告警 ${(r.validation_warnings || []).length} 项</summary>${list(r.validation_warnings.map(v=>JSON.stringify(v)))}</details>` : ""}</div>${grouped}${cards.length ? "" : pendingStage(data)+funnel(data)}${postmortem(data)}</section>`;
  }
  const api={render,decision,postmortem};
  if (typeof module !== "undefined" && module.exports) module.exports=api;
  global.ResearchDecisionCards=api;
})(typeof window !== "undefined" ? window : globalThis);
