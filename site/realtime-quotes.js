/* Read-only Tencent display. Quotes live only in this closure; no ledger/data writes. */
((global) => {
  "use strict";
  const ROLES = ["index", "holding", "decision", "technical-plan"], MAX_SYMBOLS = 50, STALE_MS = 420000;
  function normalizeSymbol(value) {
    const s=String(value || "").trim();
    let m=/^(sh|sz)(\d{6})$/i.exec(s);
    if(m)return m[1].toLowerCase()+m[2];
    m=/^(\d{6})\.(SH|SZ)$/i.exec(s);
    return m ? m[2].toLowerCase()+m[1] : null;
  }
  const numeric = s => typeof s === "string" && /^[-+]?\d+(?:\.\d+)?$/.test(s.trim()) && Number.isFinite(Number(s)) ? Number(s) : null;
  function parseQuote(raw,symbol,now=new Date()) {
    const key=normalizeSymbol(symbol);if(!key || typeof raw!=="string")return null;
    const f=raw.split("~");if(f.length<=32 || f[2]!==key.slice(2))return null;
    // A.5 locked fields: 3 current, 4 previous close, 30 quote clock, 32 percent.
    const price=numeric(f[3]),previousClose=numeric(f[4]),changePct=numeric(f[32]),t=f[30];
    if(price===null || previousClose===null || price<=0 || previousClose<=0 || changePct===null || !/^\d{14}$/.test(t))return null;
    const time=`${t.slice(0,4)}-${t.slice(4,6)}-${t.slice(6,8)}T${t.slice(8,10)}:${t.slice(10,12)}:${t.slice(12,14)}+08:00`,stamp=new Date(time);
    if(!Number.isFinite(stamp.getTime()) || stamp.getTime()>now.getTime()+30000 || new Date(stamp.getTime()+28800000).toISOString().replace(/[-:T]/g,"").slice(0,14)!==t)return null;
    if(Math.abs((price/previousClose-1)*100-changePct)>0.08)return null;
    return {symbol:key,price,previousClose,changePct,time,timestamp:stamp.getTime()};
  }
  function collectSymbols(nodes,visible=()=>true) {
    const result=[];
    for(const role of ROLES)for(const node of nodes) {
      if(node.dataset.quoteRole!==role || !visible(node))continue;
      const key=normalizeSymbol(node.dataset.quoteSymbol);
      if(key && !result.includes(key) && result.length<MAX_SYMBOLS)result.push(key);
    }
    return result;
  }
  function isTradingTime(now,calendar) {
    if(!calendar)return false;
    const local=new Date(now.getTime()+28800000),day=local.toISOString().slice(0,10),minute=local.getUTCHours()*60+local.getUTCMinutes();
    return local.getUTCFullYear()===calendar.year && ![0,6].includes(local.getUTCDay()) &&
      !calendar.holiday_ranges.some(([a,b])=>a<=day && day<=b) && ((minute>=555 && minute<=690) || (minute>=780 && minute<=900));
  }
  const api={parseQuote,normalizeSymbol,collectSymbols,isTradingTime,MAX_SYMBOLS,STALE_MS};
  if(typeof module!=="undefined" && module.exports)module.exports=api;
  global.StockRealtime=api;
  if(!global.document)return;
  const doc=global.document,quotes=new Map();let timer=null,expiryTimer=null,inflight=null,enabled=false;
  const nodes=()=>[...doc.querySelectorAll(".rt-reference[data-quote-role][data-quote-symbol]")];
  const visible=node=>!node.closest(".tab:not(.on)") && node.getClientRects().length>0;
  const active=()=>!doc.hidden && isTradingTime(new Date(),global.ResearchMarketCalendar);
  const status=text=>{const el=doc.querySelector("#rt-status");if(el)el.textContent=text;};
  function render() {
    const now=Date.now();
    for(const node of nodes()) {
      const q=quotes.get(normalizeSymbol(node.dataset.quoteSymbol)),el=node.querySelector(".rt-current");if(!el)continue;
      const fresh=q && active() && q.timestamp<=now+30000 && now-q.timestamp<=STALE_MS;
      const offhours=q && q.manualOffhours && !doc.hidden && !active();
      el.textContent=fresh || offhours ? `${fresh?"盘中实时参考":"非交易时段最新参考价"} ${q.price.toFixed(2)} / ${q.changePct>0?"+":""}${q.changePct.toFixed(2)}% / 腾讯报价 ${q.time.slice(0,10)} ${q.time.slice(11,19)}` : "实时参考暂停 / 未取得 · 沿用静态快照";
      el.className="rt-current"+(fresh?" rt-intraday":"");
    }
  }
  function cancel() { if(inflight)inflight.finish("页面隐藏，保留静态快照"); }
  function refresh({manual=false}={}) {
    if(doc.hidden){cancel();render();status("页面不可见，已暂停");return;}
    if(!manual && !active()){render();status("非交易时段自动轮询暂停 · 可手动获取最新参考价");return;}
    if(inflight)return;
    const symbols=collectSymbols(nodes(),visible);
    if(!symbols.length){status("当前没有可刷新的重点标的");return;}
    const script=doc.createElement("script");script.charset="gbk";script.async=true;
    let timeout=null,done=false;
    const finish=message=>{
      if(done)return;done=true;global.clearTimeout(timeout);script.remove();
      for(const key of symbols)delete global["v_"+key];inflight=null;
      if(message){quotes.clear();status(message);}render();
    };
    inflight={finish};for(const key of symbols)delete global["v_"+key];
    script.onload=()=>{
      if(done)return;
      let count=0;quotes.clear();const now=new Date(),offhours=manual && !active();
      for(const key of symbols){const q=parseQuote(global["v_"+key],key,now);if(q && (offhours || now.getTime()-q.timestamp<=STALE_MS)){quotes.set(key,{...q,manualOffhours:offhours});count++;}}
      finish(count?null:"行情缺失或已过时，保留静态快照");if(count){
        status(`已更新 ${count}/${symbols.length} 个重点标的 · ${offhours?"非交易时段最新参考价（见腾讯原始报价时间）":"只读实时参考"}`);
        global.clearTimeout(expiryTimer);
        const local=new Date(now.getTime()+28800000),minutes=local.getUTCHours()*60+local.getUTCMinutes();
        const toClose=((minutes<=690?691:901)-minutes)*60000-local.getUTCSeconds()*1000;
        const remaining=Math.min(...[...quotes.values()].map(q=>q.timestamp+STALE_MS+1-now.getTime()));
        if(!offhours)expiryTimer=global.setTimeout(()=>{render();},Math.max(1,Math.min(remaining,toClose)));
      }
    };
    script.onerror=()=>finish("实时接口暂不可用，保留静态快照");
    timeout=global.setTimeout(()=>finish("实时接口超时，保留静态快照"),10000);
    // Exactly one allowlisted script request; no market-universe request exists.
    script.src="https://qt.gtimg.cn/q="+symbols.join(",");doc.head.appendChild(script);
  }
  function schedule(immediate=false) {
    global.clearTimeout(timer);timer=null;
    if(!enabled || doc.hidden){if(doc.hidden)cancel();render();return;}
    if(immediate)refresh();
    timer=global.setTimeout(()=>{refresh();schedule();},active()?10000:60000);
  }
  api.render=render;api.refresh=refresh;
  api.configureResearch=()=>render();
  function init() {
    const button=doc.querySelector("#rt-refresh"),checkbox=doc.querySelector("#rt-auto");
    if(button)button.addEventListener("click",()=>refresh({manual:true}));
    if(checkbox){checkbox.checked=false;checkbox.addEventListener("change",()=>{enabled=checkbox.checked;schedule(true);});}
    doc.addEventListener("visibilitychange",()=>{if(doc.hidden){quotes.clear();cancel();}schedule(true);render();});
    global.addEventListener("hashchange",render);render();status("实时参考默认关闭 · 冻结快照保留");
  }
  if(doc.readyState==="loading")doc.addEventListener("DOMContentLoaded",init);else init();
})(typeof window!=="undefined"?window:globalThis);
