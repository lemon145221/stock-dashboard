(() => {
  "use strict";
  const root = document.querySelector("#research-root");
  if (!root) return;
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const n = (v,d=2) => v == null ? "—" : Number(v).toLocaleString("zh-CN", {maximumFractionDigits:d,minimumFractionDigits:d});
  const pct = v => v == null ? "—" : (v>0?"+":"") + n(v) + "%";
  const ratio = v => v == null ? "—" : n(v*100,1)+"%";
  const cl = v => v == null ? "" : v>0?"up":v<0?"down":"";
  const clock = v => v ? String(v).replace("T"," ").slice(0,19) : "尚未生成";
  const statusName = {eligible:"规则通过",pending:"待核实",excluded:"已排除"};
  const tag = s => `<span class="r-tag ${esc(s)}">${esc(statusName[s] || s || "待核实")}</span>`;
  const empty = s => `<div class="r-empty">${esc(s)}</div>`;
  const note = (s,k="") => `<div class="r-note ${k}">${esc(s)}</div>`;
  const table = (head,body) => `<div class="tbl-wrap"><table class="r-table"><thead><tr>${head.map(x=>`<th>${esc(x)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div>`;
  const state = {data:null,universe:null,page:"plans",day:null,mode:null,symbol:null,query:"",filter:"all",exchange:"all",offset:0,sectorWindow:"1d"};
  let busy = false, lastChecked = 0;
  const get = p => fetch(p+"?v="+Date.now(), {cache:"no-store"}).then(r=>{if(!r.ok)throw new Error("请求失败 "+r.status);return r.json();});
  const current = () => state.data.days.find(x=>x.day===state.day) || state.data.days.at(-1);
  const stockName = symbol => {
    const pools=[...(state.data.trading_plan?.plan?.candidates || []),...(state.data.draft?.forecast?.picks || []),...(state.data.intraday?.rows || []),...state.data.days.flatMap(x=>x.premarket.forecast?.picks || [])];
    return pools.find(x=>x.symbol===symbol)?.name || symbol;
  };
  const stock = (p,role="") => `${state.data.charts[p.symbol]?`<button class="r-stock" data-stock="${esc(p.symbol)}">${esc(p.name)}</button>`:esc(p.name)}<span class="r-symbol">${esc(p.symbol)}</span>${role ? liveReference(p,role) : ""}`;

  function liveReference(p,role) {
    return `<span class="rt-reference" data-quote-role="${esc(role)}" data-quote-symbol="${esc(p.symbol)}"><span class="rt-frozen">已冻结审计快照 ${n(p.quote_price)} · ${esc(clock(p.quote_at))}</span><span class="rt-current">实时参考未启用</span></span>`;
  }
  function decisionCards() {
    try { return window.ResearchDecisionCards?.render(state.data) || note("待完成双模型终审冻结"); }
    catch(e) { return note("独立决策卡暂不可用；其余研究栏目正常保留。", "warn"); }
  }
  function suspensions(W) {
    const paused=new Map();
    for(const e of [...(W?.risk_events||[])].sort((a,b)=>a.effective_at.localeCompare(b.effective_at))) {
      if(e.plan_hash&&e.plan_hash!==W.plan_hash||Date.parse(e.effective_at)>Date.now())continue;
      if(e.action==="suspend")paused.set(e.symbol,e);else if(e.action==="resume")paused.delete(e.symbol);
    }
    return paused;
  }
  function riskEvidence(W) {
    const checked=Object.entries(W.risk_checks||{}).filter(([,r])=>r.status==="blocked");
    return `<details class="r-learning" open><summary>财报与公告核验 · 优先项前置条件</summary><p>${esc(W.risk_policy||"财报与当日公告未完成核验的股票仅观察，不自动列为优先项。")}</p>${checked.map(([symbol,r])=>{const f=r.facts||{};return `<p><b>${esc(stockName(symbol))} · ${esc(symbol)}</b>：${esc(r.reason)}。${f.attributable_net_profit_ytd_yuan!=null?`截至 ${esc(r.report_period)}，归母净利润 ${n(f.attributable_net_profit_ytd_yuan/10000)} 万元，扣非净利润 ${n(f.adjusted_net_profit_ytd_yuan/10000)} 万元，经营现金流 ${n(f.operating_cash_flow_ytd_yuan/10000)} 万元。`:""}${f.new_litigation_cases?`新增诉讼仲裁 ${f.new_litigation_cases} 件，涉案 ${n(f.new_litigation_amount_yuan/10000)} 万元；${esc(f.litigation_profit_impact)}，${esc(f.litigation_party_roles)}。`:""}<br>${(r.sources||[]).filter(x=>/^https:\/\//.test(x.url)).map(x=>`<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a>`).join(" · ")}</p>`;}).join("")}<p>此次核验只覆盖上述公司，不能据此声称全市场财报均已接通。记录旧计划与暂停时间用于复盘。</p></details>`;
  }
  function timeline() {
    const d=current(), phase=(r)=>r?.status==="scored"?"已评分":r?.status==="no_candidates"?"无可评分候选":r?.status==="no_forecast"?"缺少盘前记录":r?.status==="awaiting_quotes"?"等待行情补齐":r?.status==="not_received"?"未收到结果":"等待执行";
    return `<div class="r-timeline"><div><span>09:00 · 盘前</span><b>${d.premarket.record?"已冻结 "+(d.premarket.forecast?.picks.length||0)+" 只":"未发布"}</b></div><div><span>11:40 · 午盘</span><b>${phase(d.noon)}</b></div><div><span>15:20 · 收盘</span><b>${phase(d.close)}</b></div><div><span>20:30 · 学习复盘</span><b>保留原预测，验证改动</b></div></div>`;
  }
  function shell() {
    const D=state.data, C=D.coverage, f=current().premarket.forecast, P=D.trading_plan?.plan?.trade_date===state.day?D.trading_plan.plan:null;
    const suspended=suspensions(D.trading_plan);
    const activePriority=(P?.candidates||[]).filter(r=>r.group==="priority"&&!suspended.has(r.symbol)&&D.trading_plan.risk_checks?.[r.symbol]?.status==="pass").length;
    root.innerHTML=`<div class="r-hero"><div class="r-hero-head"><div><div class="r-kicker">我的研究 / 全 A 股</div><h2>今日买卖计划与复盘</h2><p>先看触发条件、买入区间与退出参考，再核对真实成交。</p></div><button class="r-btn primary" data-action="refresh">↻ 同步行情、板块与页面</button></div><div class="r-stats"><div class="r-stat"><span>全市场逐股扫描</span><b>${n(C.audited,0)}</b><span>上海、深圳、北交所</span></div><div class="r-stat"><span>计划制定时的现金</span><b>${P?n(P.budget.available_cash,0):"—"}</b><span>真实余额见“我的账户”</span></div><div class="r-stat"><span>技术条件计划</span><b>${P?.candidates.length||0}<small style="font-size:13px"> 只</small></b><span>当前可执行优先 ${activePriority} 只 · 未确认成交</span></div><div class="r-stat"><span>最近已完成日线</span><b style="font-size:20px">${esc(D.research_data_freshness?.completed_daily_date||C.technical_date||"待补齐")}</b><span>原冻结审核日线 ${esc(C.technical_date||"待补齐")} · 网页同步 ${esc(clock(D.generated_at))}</span></div></div></div>
    <div class="r-toolbar"><label>查看日期 <select id="r-day">${D.days.slice().reverse().map(x=>`<option ${x.day===state.day?"selected":""}>${esc(x.day)}</option>`).join("")}</select></label><span class="r-muted">${esc(D.strategy_version)} · 北京时间</span></div>${timeline()}
    <nav class="r-nav" aria-label="个人研究栏目">${[["plans","今日买卖计划"],["cards","双模型决策与复盘"],["picks","原盘前记录"],["sectors","板块观察"],["noon","午盘复盘"],["close","收盘复盘"],["universe","全A扫描"],["learning","学习记录"],["help","使用说明"]].map(([id,t])=>`<button data-page="${id}" class="${state.page===id?"on":""}">${t}</button>`).join("")}</nav><div id="r-content"></div><p class="r-small">${esc(D.schedule.execution)} 研究模型为历史统计基线，缺失的财报、资金和风险证据会保留在逐股判定中。</p>`;
    const content=root.querySelector("#r-content");
    if(state.page==="plans")content.innerHTML=plansPanel()+decisionCards();
    else if(state.page==="cards")content.innerHTML=decisionCards();
    else if(state.page==="picks")content.innerHTML=picksPanel();
    else if(state.page==="sectors")content.innerHTML=sectorPanel();
    else if(state.page==="noon"||state.page==="close")content.innerHTML=reviewPanel(state.page);
    else if(state.page==="learning")content.innerHTML=learningPanel();
    else if(state.page==="help")content.innerHTML=helpPanel();
    else if(state.page==="universe") {content.innerHTML=universePanel(); if(state.universe) universeTable();else loadUniverse();}
    window.StockRealtime?.render();
  }
  function plansPanel() {
    const wrap=state.data.trading_plan,P=wrap?.plan;
    if(!P||P.trade_date!==state.day)return `<div class="card"><h2>今日技术交易计划</h2>${empty("该日期尚无技术交易计划。正式盘前记录与历史草稿可在旁边栏目查看。")}</div>`;
    const paused=suspensions(wrap);
    const rows=P.candidates.map(r=>paused.has(r.symbol)?{...r,group:"suspended",planned_shares:0,risk_reason:paused.get(r.symbol).reason}:wrap.risk_checks?.[r.symbol]?.status!=="pass"?{...r,group:wrap.risk_checks?.[r.symbol]?.status==="blocked"?"risk_blocked":"risk_pending",planned_shares:0,risk_reason:wrap.risk_checks?.[r.symbol]?.reason||"风险尚未核验"}:r),primary=rows.filter(r=>r.group==="priority");
    const B={...P.budget,priority_count:primary.length,maximum_priority_cash:primary.reduce((a,r)=>a+r.maximum_cash_if_selected,0),cash_after_priority_scenarios:P.budget.available_cash-primary.reduce((a,r)=>a+r.maximum_cash_if_selected,0)};
    const expired=Date.now()>Date.parse(rows[0]?.entry_expires_at||P.created_at);
    if(!state.symbol&&primary[0])state.symbol=primary[0].symbol;
    return `<div class="card"><div class="r-toolbar"><h2>${esc(P.trade_date)} · ${P.phase==="premarket"?"盘前":"盘中新增"}技术交易计划</h2><span class="r-tag ${expired?"excluded":"pending"}">${expired?"新买入时段已结束":"条件计划 · 未确认成交"}</span></div><p class="r-small">生成于 ${esc(clock(P.created_at))}；行情取得于 ${esc(clock(P.snapshot_at))}。全A股扫描 ${P.universe_count} 只，执行候选仅限你已开通的沪深主板。原正式盘前名单 ${current().premarket.forecast?.picks.length||0} 只保持原记录。</p>${note("这是你选择的独立技术计划，完整Growdu财报、资金及风险核验仍未完成。计划、行情触价和真实成交分别记录；账户目前的现金与持仓不会因这些计划自动改变。","warn")}${rows.some(r=>r.group==="suspended")?note("原优先计划已暂停：已核实公司披露的亏损及相关风险。旧价格仅保留用于复盘，不再作为当前执行建议；其他未核验备选不自动递补。","warn"):""}${riskEvidence(wrap)}${expired?note("这些价格仅保留用于复盘，已过当日新买入有效时段。","warn"):note(P.entry_rule)}<div class="r-plan-priority">${primary.map(r=>`<article class="r-plan-card"><div class="r-toolbar"><div><span class="r-tag pending">优先计划 ${r.rank} · 未成交</span><h3>${esc(r.name)} <small class="r-muted">${esc(r.symbol)}</small></h3></div><span class="r-muted">原规则：${esc(statusName[r.growdu_status]||r.growdu_status)}</span></div><div class="r-entry">条件买入区间 <b>${n(r.buy_low)}–${n(r.buy_high)} 元</b></div><p class="r-small">生成后上破 ${n(r.buy_low)} 才考虑；超过 ${n(r.buy_high)} 不追价。</p><div class="r-price-grid"><div><span>止损参考</span><b>${n(r.stop_loss)}</b></div><div><span>第一止盈参考</span><b>${n(r.take_profit_1)}</b></div><div><span>第二止盈参考</span><b>${n(r.take_profit_2)}</b></div><div><span>条件计划股数</span><b>${r.planned_shares} 股</b></div></div><p class="r-small">按区间上沿并预留费用：最多 ${n(r.maximum_cash_if_selected)} 元。<br>有效：${esc(clock(r.valid_from))} 至 ${esc(clock(r.entry_expires_at))}。<br>今日买入最早 ${esc(r.earliest_sell_date)} 可卖出。<br>技术依据：${esc(r.rationale)}</p><p class="r-small">当时参考价 ${n(r.quote_price)} 元 · ${esc(clock(r.quote_at))} · ${esc(r.quote_crosscheck)}</p>${liveReference(r,"technical-plan")}</article>`).join("")}</div>${!primary.length?empty("当前没有可执行优先项：风险核验、持仓或资金条件未满足。"):""}<div class="r-note">${rows.length}只条件计划中，优先项最多同时 ${B.maximum_positions} 只；其余为备选，不能叠加当成全部买入。若优先项均按最高参考价成交，预计占用不超过 ${n(B.maximum_priority_cash)} 元（含每项${B.fee_reserve_per_order}元费用预留），余款至少 ${n(B.cash_after_priority_scenarios)} 元。</div>${table(["分组","股票","条件买入区间","止损参考","止盈参考1 / 2","本轮计划股数"],rows.map(r=>`<tr><td><span class="r-tag ${r.group==="priority"?"pending":""}">${r.group==="suspended"?"已暂停":r.group==="priority"?"优先":r.group==="risk_pending"?"待核实观察":r.group==="risk_blocked"?"风险排除":"备选"}</span></td><td>${stock(r,"technical-plan")}</td><td>${r.group==="suspended"?"已暂停（原价仅供复盘）":r.group.startsWith("risk_")?"仅观察，待风险核验":n(r.buy_low)+"–"+n(r.buy_high)}</td><td>${n(r.stop_loss)}</td><td>${n(r.take_profit_1)} / ${n(r.take_profit_2)}</td><td>${r.planned_shares?`${r.planned_shares} 股`:"未安排"}</td></tr>`).join(""))}<p class="r-small">${esc(P.exit_rule)}</p><details class="r-learning"><summary>查看方法、风险缺口与核验值</summary><p>${esc(P.parameter_note)}</p><p>所有候选仍有待核实事项：完整财报、板块资金、监管调查、解禁及公告风险。止盈价是按风险倍数推导的退出参考，尚未验证收益。</p><p>计划 SHA256：<code style="overflow-wrap:anywhere">${esc(wrap.plan_hash)}</code></p></details></div>${chartPanel()}`;
  }
  function technicalReviewPanel(phase) {
    const W=state.data.trading_plan,P=W?.plan;
    if(!P||P.trade_date!==state.day)return "";
    const R=W.reviews?.[phase];
    let html=`<div class="card"><h2>技术交易计划 · ${phase==="noon"?"午盘":"收盘"}触价核验</h2>`;
    if(!R)return html+empty("等待对应时点核验。此处核对价格触区间，不确认你的实际成交。")+"</div>";
    html+=note(R.summary||"已取得行情观察记录",R.status==="plan_created_after_boundary"?"warn":"");
    if(R.rows?.length)html+=table(["股票","行情观察","观察价","观察时点","成交记录"],R.rows.map(r=>`<tr><td>${esc(r.name)}<span class="r-symbol">${esc(r.symbol)}</span></td><td>${r.status==="price_zone_touched"?"触及买入区间":r.status==="not_touched"?"未触及":r.status==="suspended"?"已暂停 · "+clock(r.suspended_at)+(r.price_zone_touched_before_suspension?"（暂停前曾触区间）":"（暂停前未触区间）"):"数据待补"}</td><td>${n(r.observed_price)}</td><td>${esc(clock(r.observed_at))}</td><td>未确认成交</td></tr>`).join(""));
    return html+"</div>";
  }
  function picksPanel() {
    const D=state.data, today=current(), official=today.premarket, f=official.forecast;
    if(!state.mode) state.mode=f?.picks.length?"official":D.intraday?.created_at?.startsWith(state.day)?"intraday":"official";
    const draft=D.draft?.forecast?.trade_date===state.day?D.draft.forecast:null, watch=D.intraday?.created_at?.startsWith(state.day)?D.intraday:null;
    if((state.mode==="draft"&&!draft)||(state.mode==="intraday"&&!watch))state.mode="official";
    const modes=`<div class="r-toolbar"><label>名单类型 <select id="r-mode"><option value="official" ${state.mode==="official"?"selected":""}>正式盘前记录 · ${f?.picks.length||0}只</option>${draft?`<option value="draft" ${state.mode==="draft"?"selected":""}>${esc(draft.trade_date)} 昨晚草稿 · ${draft.picks.length}只（未正式发布）</option>`:""}${watch?`<option value="intraday" ${state.mode==="intraday"?"selected":""}>${esc(clock(watch.created_at))} 盘中观察 · ${watch.rows.length}只</option>`:""}</select></label></div>`;
    let body=note("规则通过：全部必要条件已确认；已排除：至少一项条件明确不符，不进入正式候选；待核实：关键资料不足，暂不能判为通过。这里的规则来自你指定的 Growdu《A股股票筛选规则》。"), picks=[];
    if(state.mode==="official") {
      body+=note(official.record?`冻结于 ${clock(official.record.published_at)}。${f?.selection_note||""}`:"当天尚未发布正式盘前记录。", official.incident?"warn":"");
      if(official.incident)body+=note(`当日运行记录：${official.incident.reason} 修复已应用于之后的新运行；当天原名单保持为空。`,"warn");
      picks=f?.picks||[];
      if(!picks.length)body+=empty("当天没有逐股盘前预测，因此午盘、收盘不能计算逐股命中率。可以切换查看昨晚草稿与盘中观察，二者分别保留自己的时间和用途。");
      if(official.record?.forecast_hash)body+=`<details class="r-small"><summary>查看冻结记录校验值</summary><code style="overflow-wrap:anywhere">${esc(official.record.forecast_hash)}</code></details>`;
    } else if(state.mode==="draft") {
      picks=draft?.picks||[];
      body+=note(`这是 ${clock(draft?.data_cutoff)} 生成、面向 ${draft?.trade_date} 的草稿，尚未正式发布。以下区间是当时的模型估计，不能计入正式盘前命中。`,"warn");
      body+=`<p class="r-small">${esc(draft?.selection_note||"")}</p>`;
    } else {
      body+=note(`盘中观察建立于 ${clock(watch?.created_at)}。当日原盘前名单为 ${f?.picks.length||0} 只；以下名单使用开盘后的行情筛选，未通过全部 Growdu 条件，不计入盘前预测评分。`,"warn");
      body+=table(["顺序","股票","观察价 / 当时涨跌","技术依据","规则判定","观察说明"],(watch?.rows||[]).map(p=>`<tr><td>${p.priority}</td><td>${stock(p)}</td><td>${n(p.price)}<br><span class="${cl(p.pct)}">${pct(p.pct)}</span><span class="r-symbol">${esc(clock(p.quote_at))}</span></td><td class="r-small">MA20 ${n(p.ma20)}<br>MA60 ${n(p.ma60)}<br>RSI14 ${n(p.rsi14,1)}</td><td class="r-reason">${tag(p.rule_status)}<div class="r-small">${esc(p.rule_explanation||"详见全A扫描逐股判定")}</div></td><td class="r-reason">${esc(p.observation_note)}${p.attention_flags?.length?`<br><span class="down">${esc(p.attention_flags.join("；"))}</span>`:""}</td></tr>`).join(""));
    }
    if(picks.length) {
      body+=table(["顺序","股票 / 板块","参考价","午盘估计涨跌","收盘估计涨跌","规则判定"],picks.map((p,i)=>`<tr><td>${i+1}</td><td>${stock(p)}<span class="r-muted">${esc(p.sector)}</span></td><td>${n(p.reference_price)}<span class="r-symbol">${esc(p.reference_date)}</span></td><td class="${cl(p.forecasts.noon.return_pct)}">${pct(p.forecasts.noon.return_pct)}<span class="r-symbol">${pct(p.forecasts.noon.low_pct)} ～ ${pct(p.forecasts.noon.high_pct)}</span></td><td class="${cl(p.forecasts.close.return_pct)}">${pct(p.forecasts.close.return_pct)}<span class="r-symbol">${pct(p.forecasts.close.low_pct)} ～ ${pct(p.forecasts.close.high_pct)}</span></td><td>${tag(p.selection_status)}<span class="r-symbol">${p.purpose==="eligible_candidate"?"规则达标候选":"研究跟踪"}</span></td></tr>`).join(""));
      const selected=picks.find(p=>p.symbol===state.symbol)||picks[0];if(!state.symbol)state.symbol=selected.symbol;
      body+=`<div class="card"><h3>${esc(selected.name)} · 预测依据</h3><p class="r-small">${esc(selected.rationale)}</p><div class="r-forecast">${["noon","close"].map(k=>{const p=selected.forecasts[k];return `<div><span>${k==="noon"?"11:30 午盘":"15:00 收盘"}估计</span><b class="${cl(p.return_pct)}">${pct(p.return_pct)}</b><p>对应价格 ${n(selected.reference_price*(1+p.return_pct/100))} 元<br>经验价格区间 ${n(selected.reference_price*(1+p.low_pct/100))} ～ ${n(selected.reference_price*(1+p.high_pct/100))} 元<br>历史上涨频率 ${ratio(p.prob_up)}</p></div>`;}).join("")}</div><p class="r-small">${esc(selected.model?.probability_method||"历史频率估计")}。训练样本 ${selected.model?.training_samples??"—"} 个，最后训练日 ${esc(selected.model?.last_training_day)}。价格区间指对应时点，历史频率不是收益保证。</p></div>`;
    }
    return `<div class="card"><h2>候选名单与走势估计</h2>${modes}${body}</div>${chartPanel()}`;
  }
  function sectorPanel() {
    const s=state.data.current_market_sectors || state.data.sectors, key="return_pct_"+state.sectorWindow;
    const rows=s.rows.slice().sort((a,b)=>(b[key]??-999)-(a[key]??-999));
    return `<div class="card"><div class="r-toolbar"><h2>板块观察 · ${esc(s.market_date)}</h2><select id="r-sector-window"><option value="1d" ${state.sectorWindow==="1d"?"selected":""}>当日涨幅排序</option><option value="5d" ${state.sectorWindow==="5d"?"selected":""}>五日涨幅排序</option></select></div>${note(`已识别 ${s.rows.length} 个行业、${s.mapped_stocks} 只成员。${s.note}`)}<div class="r-grid">${rows.slice(0,6).map((x,i)=>`<div class="r-sector"><span class="r-muted">观察顺序 ${i+1}</span><h3>${esc(x.name)}</h3><strong class="${cl(x[key])}">${pct(x[key])}</strong><p>已识别成员 ${x.member_count} 只<br>当日有效行情 ${x.valid_price_count} 只</p></div>`).join("")}</div>${table(["行业","当日涨跌","五日涨跌","成员数","资金证据"],rows.map(x=>`<tr><td>${esc(x.name)}</td><td class="${cl(x.return_pct_1d)}">${pct(x.return_pct_1d)}</td><td class="${cl(x.return_pct_5d)}">${pct(x.return_pct_5d)}</td><td>${x.member_count}</td><td>待补齐</td></tr>`).join(""))}<p class="r-small">行业涨幅用于观察强弱；正式板块推荐仍需资金、持续性及风险证据。资料时间 ${esc(clock(s.as_of))}。${s.membership_as_of?" 行业成员表时间 "+esc(clock(s.membership_as_of))+"；未核实行情 "+(s.missing_symbols?.length||0)+" 只，保留待核实。":""}</p></div>`;
  }
  function reviewPanel(phase) {
    const r=current()[phase], m=r.metrics||{}, label=phase==="noon"?"午盘":"收盘";
    const titles={waiting:`尚未到${label}核验任务`,not_received:`尚未收到${label}核验结果`,no_forecast:"当天没有正式盘前预测",no_candidates:"当天冻结名单为空",awaiting_quotes:"对应时点行情尚未齐备",scored:"已完成逐股核验"};
    let content=technicalReviewPanel(phase)+`<div class="card"><h2>${esc(state.day)} · 原盘前统计记录核验</h2>${note(titles[r.status]||r.summary||"等待数据",r.status==="scored"?"ok":"warn")}<p class="r-small">${esc(r.summary||"")} ${r.scheduled_at?"计划执行 "+esc(clock(r.scheduled_at)):""}</p><div class="r-stats"><div class="r-stat"><span>可评分 / 原名单</span><b>${m.scored??"—"} / ${m.selected??"—"}</b></div><div class="r-stat"><span>方向命中率</span><b>${ratio(m.direction_accuracy)}</b></div><div class="r-stat"><span>幅度平均误差</span><b>${n(m.mean_absolute_error_pp)}<small style="font-size:12px"> 个百分点</small></b></div><div class="r-stat"><span>区间命中率</span><b>${ratio(m.interval_coverage)}</b></div></div>`;
    if(r.rows?.length)content+=table(["股票","原预测","实际涨跌","误差(百分点)","区间核验","结果"],r.rows.map(p=>`<tr><td>${stock(p)}</td><td>${pct(p.prediction?.return_pct)}</td><td class="${cl(p.actual_return_pct)}">${pct(p.actual_return_pct)}</td><td>${n(p.error_pp)}</td><td>${p.interval_hit==null?"未评分":p.interval_hit?"落在区间内":"超出区间"}</td><td class="r-reason">${p.status!=="ok"?esc(p.reason||"行情未齐"):p.large_error?"较大偏差，需复核":p.direction_correct?"方向吻合":"方向偏差"}</td></tr>`).join(""));
    content+=`<p class="r-small">未评分 ${m.unscored??"—"} 只；较大偏差 ${m.large_error_count??"—"} 只；Brier 分数 ${n(m.brier_score,4)}。缺失数据保留在名单中。只有实际冻结的盘前记录进入这里的命中率。</p></div><div class="card r-learning"><h3>偏差如何进入下一次研究</h3><p>幅度误差达到 ${n(state.data.model.large_error_pct,1)} 个百分点时，记录待复核项：行情时点与除权口径、板块变化、公告事件，以及统计窗口是否失效。保留原预测、原数据和策略版本。</p><p>候选改动先以“待验证”保存，再比较后续至少 20 个交易日的样本外误差、概率校准与区间覆盖；验证通过后再决定是否采用。</p></div>`;
    return content;
  }
  function universePanel() {
    const C=state.data.coverage;
    return `<div class="card"><h2>全 A 股逐股扫描</h2><p class="r-small">扫描 ${C.audited} 只：沪市 ${C.exchanges.SH||0}、深市 ${C.exchanges.SZ||0}、北交所 ${C.exchanges.BJ||0}。技术日线截止 ${esc(C.technical_date)}；风险与规则判定保留逐项结果。</p><div class="r-toolbar"><input id="r-search" aria-label="搜索股票" placeholder="搜索代码、名称或行业" value="${esc(state.query)}"><select id="r-status" aria-label="规则状态">${[["all","全部规则状态"],["eligible","规则通过"],["pending","待核实"],["excluded","已排除"]].map(([v,t])=>`<option value="${v}" ${state.filter===v?"selected":""}>${t}</option>`).join("")}</select><select id="r-exchange" aria-label="交易所">${[["all","全部交易所"],["SH","上海"],["SZ","深圳"],["BJ","北京"]].map(([v,t])=>`<option value="${v}" ${state.exchange===v?"selected":""}>${t}</option>`).join("")}</select><button class="r-btn" data-action="download">下载筛选结果 CSV</button></div><div id="r-universe-table">${empty("正在加载全市场逐股结果…")}</div></div>`;
  }
  function filtered() {
    const q=state.query.trim().toLowerCase();return (state.universe?.rows||[]).filter(r=>(state.filter==="all"||r[2]===state.filter)&&(state.exchange==="all"||r[0].endsWith(state.exchange))&&(!q||[r[0],r[1],r[3]].join(" ").toLowerCase().includes(q)));
  }
  function universeTable() {
    const el=root.querySelector("#r-universe-table");if(!el)return;
    const all=filtered(), size=25, max=Math.max(0,Math.floor((all.length-1)/size)*size);state.offset=Math.min(state.offset,max);
    el.innerHTML=table(["股票","行业","规则判定","已匹配技术形态","收盘 / MA20 / MA60","RSI14","判定原因"],all.slice(state.offset,state.offset+size).map(r=>`<tr><td>${esc(r[1])}<span class="r-symbol">${esc(r[0])}</span></td><td>${esc(r[3])}</td><td>${tag(r[2])}</td><td class="r-reason">${esc(r[4].join("、")||"暂无匹配")}<span class="r-symbol">指标确认 ${r[5]} 项</span></td><td class="r-small">${n(r[7])} / ${n(r[8])} / ${n(r[9])}<span class="r-symbol">${esc(r[11]||"日线不足")}</span></td><td>${n(r[10],1)}</td><td class="r-reason">${esc(r[6])}</td></tr>`).join(""))+`<div class="r-pager"><span>匹配 ${all.length} 只 · 第 ${all.length?state.offset+1:0}–${Math.min(state.offset+size,all.length)} 只</span><div><button class="r-btn" data-action="prev" ${state.offset===0?"disabled":""}>上一页</button> <button class="r-btn" data-action="next" ${state.offset+size>=all.length?"disabled":""}>下一页</button></div></div>`;
  }
  async function loadUniverse() {try{state.universe=await get("research-data/universe.json");if(state.page==="universe")universeTable();}catch(e){const el=root.querySelector("#r-universe-table");if(el)el.innerHTML=empty("逐股数据加载失败，请刷新重试。 "+e.message);}}
  function chartPanel() {
    const symbols=Object.keys(state.data.charts);if(!symbols.length)return "";
    if(!state.symbol||!state.data.charts[state.symbol])state.symbol=symbols[0];
    const c=state.data.charts[state.symbol];
    return `<div class="card"><div class="r-toolbar"><h3>日线、均线与 MACD</h3><select id="r-chart-symbol" aria-label="选择图表股票">${symbols.map(s=>`<option value="${esc(s)}" ${s===state.symbol?"selected":""}>${esc(stockName(s))} ${esc(s)}</option>`).join("")}</select></div><p class="r-small">截止 ${esc(c.points.at(-1)?.[0])} 的已完成日线 · ${esc(c.source)} · ${c.price_adjustment==="qfq"?"前复权":esc(c.price_adjustment||"来源原口径")}。均线与 MACD 使用同一价格序列，EMA 在完整历史上预热。</p><div class="r-legend"><span><i style="background:#dd9143"></i>MA5</span><span><i style="background:#6250d6"></i>MA20</span><span><i style="background:#2a78d6"></i>DIF</span><span><i style="background:#dd9143"></i>DEA</span><span>MACD 柱 = DIF − DEA</span></div><div class="r-chart">${chartSVG(c.points)}</div><p class="r-small">悬停蜡烛可查看对应日开高低收。指标描述历史价格，金叉、站上均线本身不等于后续上涨。</p></div>`;
  }
  function chartSVG(P) {
    const W=900,H=360,L=54,R=18,T=12,B=232,M=280,MB=338, dx=(W-L-R)/Math.max(P.length,1), x=i=>L+dx*(i+.5);
    const prices=P.flatMap(p=>[p[2],p[3],p[5],p[6]]).filter(v=>Number.isFinite(v));
    let lo=Math.min(...prices),hi=Math.max(...prices);const pad=(hi-lo||1)*.08;lo-=pad;hi+=pad;const y=v=>B-(v-lo)/(hi-lo)*(B-T);
    const max=Math.max(.01,...P.flatMap(p=>p.slice(7,10).map(Math.abs))),my=v=>(M+MB)/2-v/max*(MB-M)/2;
    let s=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="日线和MACD图">`;
    for(let i=0;i<4;i++){const v=lo+(hi-lo)*i/3, yy=y(v);s+=`<line class="r-axis" x1="${L}" x2="${W-R}" y1="${yy}" y2="${yy}"/><text x="2" y="${yy+3}">${n(v)}</text>`;}
    s+=`<line class="r-axis" x1="${L}" x2="${W-R}" y1="${my(0)}" y2="${my(0)}"/><text x="2" y="${M}">MACD</text>`;
    P.forEach((p,i)=>{const k=p[4]>=p[1]?"r-candle-up":"r-candle-down",w=Math.max(2,dx*.58);s+=`<g class="${k}"><title>${esc(p[0])} 开 ${p[1]} 高 ${p[2]} 低 ${p[3]} 收 ${p[4]}</title><line x1="${x(i)}" x2="${x(i)}" y1="${y(p[2])}" y2="${y(p[3])}"/><rect x="${x(i)-w/2}" y="${Math.min(y(p[1]),y(p[4]))}" width="${w}" height="${Math.max(1,Math.abs(y(p[1])-y(p[4])))}"/></g><rect class="${p[9]>=0?"r-candle-up":"r-candle-down"}" x="${x(i)-w/2}" y="${Math.min(my(0),my(p[9]))}" width="${w}" height="${Math.max(.5,Math.abs(my(p[9])-my(0)))}"/>`;});
    for(const [col,color,map] of [[5,"#dd9143",y],[6,"#6250d6",y],[7,"#2a78d6",my],[8,"#dd9143",my]])s+=`<polyline points="${P.map((p,i)=>p[col]==null?null:`${x(i)},${map(p[col])}`).filter(Boolean).join(" ")}" stroke="${color}" stroke-width="1.6" fill="none"/>`;
    for(const i of [0,Math.floor(P.length/2),P.length-1])s+=`<text x="${x(i)}" y="355" text-anchor="middle">${esc(P[i][0])}</text>`;
    return s+"</svg>";
  }
  function helpPanel() {
    return `<div class="card r-learning"><h2>如何使用这个研究台</h2><h3>先看数据日期，再看名单身份</h3><p>股票表上的价格、时间和日线截止日期分别保留。09:47 的观察价是当时的价格；“最近已完成日线”是指标使用的历史截止日期。</p><div class="r-grid"><div class="r-sector"><h3>正式盘前记录</h3><p>交易日09:15前冻结。名单、原预测和策略版本保留；午盘和收盘只对这份记录评分。当天没有有效名单时显示0只。</p></div><div class="r-sector"><h3>研究草稿</h3><p>提前生成的研究方案，尚未正式发布。可以查看走势区间和统计依据，不计入正式盘前命中率。</p></div><div class="r-sector"><h3>盘中观察</h3><p>使用开盘后已发生的行情筛选，适合观察技术形态变化。保留当时价格和原规则判定，不替代盘前记录。</p></div></div><h3>Growdu条件是什么</h3><p>来源是你指定的 <a href="https://growdu.cn/2026/07/29/source-tracks/life/L3-economy/A%E8%82%A1%E8%82%A1%E7%A5%A8%E7%AD%9B%E9%80%89%E8%A7%84%E5%88%99/" target="_blank" rel="noopener noreferrer">Growdu《A股股票筛选规则》</a>。先检查大盘、板块、风险排除与资料时点，再匹配六类策略之一，并要求至少两项技术指标确认。文章中没有精确定义的阈值属于实现参数，保存在本地规则配置中。</p><p>${tag("eligible")} 必要条件全部确认；${tag("excluded")} 至少一项明确不符；${tag("pending")} 证据不足。排除和待核实都是当前规则的判定，不能据此推断股票一定上涨或下跌。</p><h3>三个页面的逻辑</h3><p>“今日买卖计划”是你选择的独立技术条件计划，先按16,000元现金、最多同时两只和每只不超过20%作为预算。条件买入区间、止损与止盈参考分别列明；只有你确认的真实成交才会改变“我的账户”。</p>${table(["栏目","范围与方法","用途"],[['主板行情','沪深主板；市场宽度、涨跌家数和20日涨幅排名','了解市场状况，排名不等于推荐名单'],['F版信号','沪深主板；首次进入Top2后的回撤条件、市值等原版规则','单独观察原策略触发情况'],['我的研究','沪深北全部A股；指定文章规则、技术条件和历史分布模型','查看候选依据与午盘、收盘预期误差']].map(r=>`<tr>${r.map(x=>`<td class="r-reason">${esc(x)}</td>`).join('')}</tr>`).join(''))}<h3>每天的查看顺序</h3><ol><li>盘前09:00后：查看正式盘前记录、数据截止时间和逐股判定。只有“规则通过”属于正式达标候选，数量不足时按实际数量展示。</li><li>午盘11:40后：查看11:30价格与原预测的方向、幅度、区间偏差，缺失数据保留未评分原因。</li><li>收盘15:20后：查看15:00核验与较大误差记录。候选改动先保存为待验证，保留原预测。</li><li>“我的账户”：核对你提供的资金、实际持仓和已成交记录。网页手动记账，未接通券商自动交易。</li></ol><p>${esc(state.data.schedule.execution)}</p></div>`;
  }
  function learningPanel() {
    const l=state.data.learning;if(!l)return empty("尚未生成学习记录。");
    const link=u=>/^https:\/\//.test(u)?`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">来源资料 ↗</a>`:"";
    return `<div class="card r-learning"><h2>技术资料与研究改进</h2><p class="r-small">资料记录日期 ${esc(l.date)}；策略改动状态与原始资料保留在每日记录中。</p><div class="r-grid">${(l.knowledge_summary||[]).map(x=>`<div class="r-sector"><h3>${esc(x.topic)}</h3><p>${esc(x.definition)}</p>${x.formula_convention?`<p>${esc(x.formula_convention)}</p>`:""}<p>${esc(x.implementation_implication||"需要后续验证")}</p>${(x.source_urls||[]).map(link).join(" · ")}</div>`).join("")}</div><h3>候选改动 · 待验证</h3><ul>${(l.candidate_changes||[]).map(x=>`<li>${esc(x.proposal)} <span class="r-tag pending">待验证</span></li>`).join("")}</ul><p>${esc(l.out_of_sample_validation_plan?.method||"")}</p><p>${esc(l.out_of_sample_validation_plan?.promotion||"")}</p><h3>公开作者资料</h3>${note("以下为已保存的公开主页快照。粉丝数、近期发表时间与正文仍需每日复核；公开观点不会直接变成已验证的策略条件。","warn")}<div class="r-grid">${(l.blogger_views||[]).map(x=>`<div class="r-sector"><h3>${esc(x.account)}</h3><p>记录时粉丝 ${n(x.followers_in_page_snapshot,0)}<br>${esc(x.accessible_evidence)}</p><p>${esc(x.limits)}</p>${link(x.url)}</div>`).join("")}</div></div>${chartPanel()}`;
  }
  root.addEventListener("click",e=>{
    const page=e.target.closest("[data-page]");if(page){state.page=page.dataset.page;shell();return;}
    const s=e.target.closest("[data-stock]");if(s){state.symbol=s.dataset.stock;shell();return;}
    const action=e.target.closest("[data-action]")?.dataset.action;
    if(action==="refresh")window.PlatformFreshness?.request ? window.PlatformFreshness.request() : window.OPS?.update();
    if(action==="prev"||action==="next"){state.offset+=action==="prev"?-25:25;universeTable();}
    if(action==="download"&&state.universe){const csv=[state.universe.columns,...filtered()].map(r=>r.map(v=>{let s=Array.isArray(v)?v.join("、"):String(v??"");if(typeof v!=="number"&&/^[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}).join(",")).join("\r\n");const u=URL.createObjectURL(new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=u;a.download=`全A扫描_${state.data.coverage.technical_date}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
  });
  root.addEventListener("change",e=>{
    const id=e.target.id,v=e.target.value;
    if(id==="r-day"){state.day=v;state.mode=null;shell();}
    if(id==="r-mode"){state.mode=v;shell();}
    if(id==="r-chart-symbol"){state.symbol=v;shell();}
    if(id==="r-sector-window"){state.sectorWindow=v;shell();}
    if(id==="r-status"||id==="r-exchange"){state[id==="r-status"?"filter":"exchange"]=v;state.offset=0;universeTable();}
  });
  root.addEventListener("input",e=>{if(e.target.id==="r-search"){state.query=e.target.value;state.offset=0;universeTable();}});
  async function refresh(force=false) {
    if(busy||(!force&&Date.now()-lastChecked<60000))return;
    busy=true;lastChecked=Date.now();
    try{const d=await get("research-data/research.json");if(d.schema_version!==1)throw new Error("研究数据版本不支持");const changed=!state.data||state.data.generated_at!==d.generated_at;const wasToday=state.day===state.data?.today;state.data=d;window.PlatformFreshness?.recordResearch(d);window.StockRealtime?.configureResearch(d);if(!state.day||wasToday)state.day=d.today;if(changed||force){state.universe=null;shell();}}
    catch(e){if(!state.data)root.innerHTML=empty("研究结果暂时无法加载。"+e.message);else if(force)alert("刷新失败，保留上次研究结果："+e.message);}
    finally{busy=false;}
  }
  window.addEventListener("focus",()=>refresh());
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh();});
  setInterval(()=>{if(!document.hidden)refresh();},90000);
  setInterval(()=>{if(state.data&&state.page==="plans"&&!document.hidden)shell();},60000);
  refresh(true);
})();
