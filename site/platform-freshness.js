/* Per-source dates and an explicit synchronized refresh; no trading or quote writes. */
((global)=>{
  "use strict";
  function summary(f={},research={},report={}) {
    const sector=research.current_market_sectors || {},parts=[`原 F 行情 ${f.date || report.components?.f_market?.market_date || "待加载"}`];
    if(f.generated_at)parts[0]+=`（生成 ${f.generated_at}）`;
    parts.push(`板块行情 ${sector.market_date || report.components?.sectors?.market_date || "待同步"}`);
    parts.push(`研究日线 ${research.research_data_freshness?.completed_daily_date || research.research_funnel?.technical_data_date || "待加载"}`);
    if(research.generated_at)parts.push(`网页数据 ${String(research.generated_at).replace("T"," ").replace(/\+08:00$/,"")}`);
    return parts.join(" · ")+"（北京时间）";
  }
  function complete(report,runId=null) {
    return !!report && report.status==="ok" && (!runId || String(report.workflow_run_id)===String(runId)) && !!report.target_trade_date &&
      report.components?.f_market?.status==="ok" && report.components?.sectors?.status==="ok" &&
      report.components.f_market.market_date===report.target_trade_date && report.components.sectors.market_date===report.target_trade_date;
  }
  const api={summary,complete};if(typeof module!=="undefined" && module.exports)module.exports=api;global.PlatformFreshness=api;
  if(!global.document)return;
  const doc=global.document,state={f:{},research:{},report:{}};
  function render(){
    const header=doc.querySelector("#asof");if(header)header.textContent=summary(state.f,state.research,state.report);
    const el=doc.querySelector("#platform-sync-status"),r=state.report;if(!el)return;
    el.textContent=complete(r)?`原F与板块已同步至 ${r.target_trade_date} · 完成 ${r.completed_at || ""}`:
      r.status==="partial"?`同步未全部完成：原F ${r.components?.f_market?.status || "pending"}；板块 ${r.components?.sectors?.status || "pending"}。旧值保留并标明日期。`:
      "同步状态待核实；各区块保留实际数据日期。";
  }
  api.recordF=value=>{state.f=value || {};render();};
  api.recordResearch=value=>{state.research=value || {};if(value?.platform_refresh)state.report=value.platform_refresh;render();};
  api.load=async()=>{
    try{const response=await global.fetch("data/platform_refresh.json?v="+Date.now(),{cache:"no-store"});if(!response.ok)throw Error("sync report unavailable");state.report=await response.json();render();return state.report;}
    catch{render();return null;}
  };
  api.request=()=>global.OPS?.update?global.OPS.update():Promise.resolve(null);
  if(doc.readyState==="loading")doc.addEventListener("DOMContentLoaded",()=>api.load());else api.load();
})(typeof window!=="undefined"?window:globalThis);
