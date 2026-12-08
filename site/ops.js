// 只触发公开行情同步，不读取或写入个人账本。
// 令牌只存在本机浏览器（localStorage），不会写进仓库；没有令牌的访客只能看、不能改。
(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------- 仓库（从网址推出来：<用户>.github.io/<仓库>/）
  const REPO = (() => {
    const h = location.hostname.match(/^([^.]+)\.github\.io$/i);
    const p = location.pathname.split("/").filter(Boolean)[0];
    return h && p ? `${h[1]}/${p}` : "lemon145221/stock-dashboard";
  })();
  const API = "https://api.github.com/repos/" + REPO;
  const WORKFLOW = "daily.yml";

  const KEY = "dash-gh-token";
  const token = () => { try { return localStorage.getItem(KEY) || ""; } catch (e) { return ""; } };
  const setToken = (t) => { try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); } catch (e) {} };

  async function gh(path, opt = {}) {
    const r = await fetch(path.startsWith("http") ? path : API + path, {
      ...opt,
      headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + token(), "X-GitHub-Api-Version": "2022-11-28",
        ...(opt.body ? { "Content-Type": "application/json" } : {}) },
      cache: "no-store",
    });
    if (r.status === 204) return null;
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const m = j.message || r.statusText;
      if (r.status === 401) throw new Error("令牌无效或已过期，请在“行情同步设置”里重新填写");
      if (r.status === 403 || r.status === 404) throw new Error(`没有权限（${m}）：令牌需要本仓库的 Actions 读写权限`);
      if (r.status === 409) throw new Error("文件刚被别处改过，请重试");
      throw new Error(`${r.status} ${m}`);
    }
    return j;
  }
  // ---------- 进度提示（右下角）
  const toast = document.createElement("div"); toast.id = "ops-toast"; document.body.appendChild(toast);
  let toastTimer;
  function say(html, kind = "", stay = true) {
    clearTimeout(toastTimer);
    toast.className = "on " + kind; toast.innerHTML = html + `<button class="x" title="关闭">×</button>`;
    toast.querySelector(".x").onclick = () => (toast.className = "");
    if (!stay) toastTimer = setTimeout(() => (toast.className = ""), 6000);
  }

  // 等 Actions 跑完 → 刷新页面数据
  async function verifyPublished(runId) {
    let last=null;
    for(let attempt=0;attempt<8;attempt++) {
      try {
        const response=await fetch("data/platform_refresh.json?v="+Date.now(),{cache:"no-store"});
        if(response.ok){last=await response.json();if(String(last.workflow_run_id)===String(runId))return last;}
      } catch(e) { /* Keep waiting for the newly deployed public status, never send the token here. */ }
      await new Promise(resolve=>setTimeout(resolve,2500));
    }
    return last && String(last.workflow_run_id)===String(runId)?last:null;
  }
  async function waitRun(filter, label, verifySync=false) {
    const t0 = Date.now(); let run = null;
    while (Date.now() - t0 < 12 * 60e3) {
      await new Promise((r) => setTimeout(r, run ? 8000 : 5000));
      try {
        const j = await gh(`/actions/workflows/${WORKFLOW}/runs?per_page=10&${filter.q}`);
        run = (j.workflow_runs || []).find(filter.match) || run;
      } catch (e) { continue; }
      const sec = Math.round((Date.now() - t0) / 1000);
      if (!run) { say(`<b>${label}</b><div>等待 GitHub 开始运行…（${sec} 秒）</div>`); continue; }
      const link = `<a href="${run.html_url}" target="_blank" rel="noopener">运行详情</a>`;
      if (run.status !== "completed") {
        say(`<b>${label}</b><div>${run.status === "queued" ? "排队中" : "运行中"}…（${sec} 秒，通常 1–3 分钟）· ${link}</div>`);
        continue;
      }
      if (run.conclusion === "success") {
        if(verifySync) {
          const result=await verifyPublished(run.id);
          if(window.PlatformFreshness?.complete(result,run.id))say(`<b>同步完成：${esc(result.target_trade_date)}</b><div>原F行情与板块数据日期一致，正在重载页面…</div>`,"ok");
          else say(`<b>同步未全部通过</b><div>原F：${esc(result?.components?.f_market?.status || "待核实")}；板块：${esc(result?.components?.sectors?.status || "待核实")}。${link}，页面将保留各来源实际日期。</div>`,"bad");
        } else say(`<b>${label}：完成</b><div>正在刷新页面…</div>`, "ok");
        setTimeout(() => location.reload(), verifySync?6000:4000);
      } else {
        say(`<b>${label}：失败（${esc(run.conclusion)}）</b><div>${link}</div>`, "bad");
      }
      return;
    }
    say(`<b>${label}</b><div>等了很久还没结束，稍后手动刷新页面看看。</div>`, "bad");
  }

  let refreshing=false;
  async function triggerUpdate() {
    if(refreshing)return;
    if (!token()) { openSetup(); say("先在 <b>本地记账 → 行情同步设置</b> 填一次 GitHub 令牌", "", false); return; }
    const since = new Date(Date.now() - 60e3).toISOString();
    refreshing=true;say("<b>同步原F行情与板块</b><div>正在通知 GitHub；已完成日线更新，研究卡片保留原审计时点…</div>");
    try {
      await gh(`/actions/workflows/${WORKFLOW}/dispatches`, { method: "POST", body: JSON.stringify({ ref: "main", inputs: { mode: "daily" } }) });
      await waitRun({ q: "event=workflow_dispatch", match: (r) => r.created_at >= since }, "同步原F行情与板块（仅使用已完成行情；等待部署与日期核验）",true);
    } catch (e) { say(`<b>更新失败</b><div>${esc(e.message)}</div>`, "bad"); }
    finally {refreshing=false;}
  }

  // ---------- 行情同步设置
  function openSetup() {
    try { location.hash = "live"; } catch (e) {}
    const d = $("#ops-setup"); if (d) { d.open = true; setTimeout(() => d.scrollIntoView({ behavior: "smooth", block: "center" }), 50); }
  }
  function setupHTML() {
    const has = !!token();
    return `<details id="ops-setup"${has ? "" : " open"}><summary>行情同步设置${has ? "（已设置令牌）" : "（第一次用先设置）"}</summary>
      <ol class="steps">
        <li>打开 <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub → 新建 Fine-grained 令牌</a>（要先登录 GitHub）。</li>
        <li><b>Token name</b> 随便填（如 dashboard）；<b>Expiration</b> 选 1 年或 Custom。</li>
        <li><b>Repository access</b> 选 <b>Only select repositories</b> → 只选 <b>${esc(REPO.split("/")[1])}</b>。</li>
        <li><b>Permissions → Repository permissions</b>：只为 <b>Actions</b> 选 Read and write（无需 Contents 写权限）。</li>
        <li>点 <b>Generate token</b>，复制 <code>github_pat_</code> 开头那串，粘到下面保存。</li>
      </ol>
      <div class="opsb">
        <input id="tok" type="password" placeholder="github_pat_…" autocomplete="off" style="flex:1;min-width:200px">
        <button class="primary" id="tok-save">保存令牌</button>
        ${has ? `<button class="sec" id="tok-del">清除</button>` : ""}
      </div>
      <p class="hint">令牌只保存在这台设备的浏览器里，不会上传到仓库；换手机/电脑要再填一次。网页是公开的，但别人没有令牌只能看，改不了。</p>
    </details>`;
  }
  async function saveToken() {
    const t = $("#tok").value.trim();
    if (!t) return;
    setToken(t);
    try {
      await gh(`/actions/workflows/${WORKFLOW}`);
      say("<b>令牌可用</b><div>可读取工作流；手动同步还需要令牌的 Actions 写权限。</div>", "ok", false);
      mount();
    } catch (e) { setToken(""); say(`<b>令牌不可用</b><div>${esc(e.message)}</div>`, "bad"); }
  }
  // ---------- 挂到页面
  function mount() {
    const card = $("#ops-card"); if (!card) return;
    card.innerHTML = `<div class="card-h"><h2>公开行情同步</h2><button class="sec" id="ops-update">↻ 更新行情</button></div>${setupHTML()}`;
    $("#tok-save").onclick = saveToken;
    if ($("#tok-del")) $("#tok-del").onclick = () => { if (confirm("清除这台设备上保存的令牌？")) { setToken(""); mount(); } };
    $("#ops-update").onclick = triggerUpdate;
  }
  window.OPS = { init: mount, update: triggerUpdate };
  const hb = $("#update-btn"); if (hb) hb.onclick = triggerUpdate;
})();
