"""Synchronize original F market data and dated sector observations; never record trades.

F rules remain in the unmodified native engine. This module controls transport,
exports and timestamps only. Industry membership is a dated static reference.
"""
from __future__ import annotations
import argparse
from contextlib import contextmanager
import csv
from datetime import datetime,timedelta,timezone
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import random
import re
import statistics
import sys
import threading
import time
from types import SimpleNamespace
import uuid

ROOT=Path(__file__).resolve().parents[1]
TZ=timezone(timedelta(hours=8))

def now():return datetime.now(TZ)
def iso(value=None):return (value or now()).astimezone(TZ).isoformat(timespec="seconds")
def read(path,default=None):
    path=Path(path)
    return json.loads(path.read_text(encoding="utf-8-sig")) if path.is_file() else default
def write(path,value):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True);tmp=path.with_name(path.name+"."+uuid.uuid4().hex+".tmp")
    tmp.write_text(json.dumps(value,ensure_ascii=False,allow_nan=False,separators=(",",":"))+"\n",encoding="utf-8");os.replace(tmp,path)
def number(value):
    try:
        result=float(value)
        return result if math.isfinite(result) else None
    except (ValueError,TypeError,OverflowError):return None
def fingerprint(root):
    paths=list((Path(root)/"engine").glob("*.py"))+[Path(root)/"live/trades.csv",Path(root)/"live/config.json"]
    return {str(p.relative_to(root)):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths if p.is_file()}

class SerialTransport:
    def __init__(self,operation,interval=1.2,*,clock=time.monotonic,sleep=time.sleep,jitter=None):
        if interval<1.2:raise ValueError("minimum interval is 1.2 seconds")
        self.operation=operation;self.interval=interval;self.clock=clock;self.sleep=sleep;self.jitter=jitter or (lambda:random.uniform(.1,.3));self.last=None;self.lock=threading.Lock();self.requests=0
    def __call__(self,*args,**kwargs):
        with self.lock:
            retries=kwargs.pop("retries",3)
            for attempt in range(retries):
                if self.last is not None:self.sleep(max(0,self.interval-(self.clock()-self.last))+self.jitter())
                try:self.requests+=1;return self.operation(*args,**kwargs,retries=1)
                except Exception:
                    if attempt+1>=retries:raise
                    self.sleep(min(30,1.2*2**attempt)+self.jitter())
                finally:self.last=self.clock()

@contextmanager
def throttled(fetch):
    original=fetch.http_get;limited=SerialTransport(original);fetch.http_get=limited
    try:yield limited
    finally:fetch.http_get=original

def native_modules():
    sys.path.insert(0,str(ROOT)) if str(ROOT) not in sys.path else None
    import run_daily
    from engine import fetch
    return run_daily,fetch

def snapshot_rows(data,day):
    path=Path(data)/"snapshots"/(day+".csv.gz")
    if not path.is_file():return {}
    with gzip.open(path,"rt",encoding="utf-8-sig") as handle:
        return {r["code"]:r for r in csv.DictReader(handle)}

def quote_records(text,day,*,fetched_at,source):
    """Only validated fields 2/3/4/30; wrong-date and missing prices stay absent."""
    rows={}
    for match in re.finditer(r'v_((?:sh|sz)\d{6})="([^"\r\n]*)";',text):
        code=match[1];fields=match[2].split("~")
        if len(fields)<=30 or fields[2]!=code[2:] or not re.fullmatch(r"\d{14}",fields[30]):continue
        try:observed=datetime.strptime(fields[30],"%Y%m%d%H%M%S").replace(tzinfo=TZ)
        except ValueError:continue
        close=number(fields[3]);previous=number(fields[4])
        if observed.date().isoformat()!=day or observed>datetime.fromisoformat(fetched_at) or close is None or previous is None or min(close,previous)<=0:continue
        rows[code]={"close":close,"preclose":previous,"source":source,"trade_date":day,"observed_at":iso(observed),"fetched_at":fetched_at,"available_at":fetched_at,"announced_at":None}
    return rows

def five_day_return(code,days,history):
    if len(days)!=5:return None
    product=1.0
    for day in days:
        row=history.get(day,{}).get(code,{})
        close=number(row.get("close"));previous=number(row.get("preclose"))
        if close is None or previous is None or min(close,previous)<=0:return None
        product*=close/previous
    return (product-1)*100

def sector_summary(membership,current,history,days,day,at):
    grouped={};missing=[]
    for symbol,meta in membership.get("members",{}).items():
        sector=meta.get("sector")
        if not sector:continue
        code=symbol[-2:].lower()+symbol[:6];grouped.setdefault(sector,[]).append(code)
    rows=[];valid_total=0
    for sector,codes in sorted(grouped.items()):
        one=[];five=[]
        for code in codes:
            row=current.get(code,{});close=number(row.get("close"));previous=number(row.get("preclose"))
            if row.get("trade_date",day)==day and close is not None and previous is not None and min(close,previous)>0:one.append((close/previous-1)*100)
            else:missing.append(code)
            value=five_day_return(code,days,history)
            if value is not None:five.append(value)
        valid_total+=len(one)
        rows.append({"name":sector,"member_count":len(codes),"valid_price_count":len(one),"valid_5d_count":len(five),
                     "return_pct_1d":statistics.fmean(one) if one else None,"return_pct_5d":statistics.fmean(five) if five else None,
                     "status":"ok" if len(one)/len(codes)>=.95 else "pending","market_date":day,"as_of":at,
                     "source":"original F dated snapshot + Tencent dated supplementary quotes; static Sina membership",
                     "fund_flow_status":"missing","method":"成员等权；五日复合连续五个交易日收盘/前收，缺任何一天不填零。"})
    for window in ("1d","5d"):
        ranked=sorted((r for r in rows if r["return_pct_"+window] is not None),key=lambda r:(-r["return_pct_"+window],r["name"]))
        for rank,row in enumerate(ranked,1):row["return_rank_"+window]=rank
    total=sum(len(v) for v in grouped.values())
    return {"schema_version":1,"status":"ok" if total and valid_total/total>=.95 else "pending","market_date":day,"as_of":at,"mapped_stocks":total,"valid_price_count":valid_total,
            "membership_as_of":membership.get("as_of"),"membership_source":membership.get("source"),"missing_symbols":sorted(missing),"rows":rows,
            "note":"行业成员沿用有日期的静态表；行情按本次收盘日期重新汇总。仅覆盖已映射成员，不代表全部A股行业覆盖；未接入净资金流。"}

def collect_sectors(data,latest,membership,fetch):
    day=latest["date"];data=Path(data);current=snapshot_rows(data,day);base_codes=set(current)
    if not current:raise ValueError("current F snapshot missing; sector date cannot be advanced")
    cached=read(data/"sector_quotes"/(day+".json"),{})
    for code,row in cached.get("rows",{}).items():
        if row.get("trade_date")==day:current.setdefault(code,row)
    codes=[s[-2:].lower()+s[:6] for s,m in membership.get("members",{}).items() if m.get("sector")]
    needed=sorted(set(codes)-set(current));errors=[];extra={}
    for offset in range(0,len(needed),60):
        batch=needed[offset:offset+60];url="https://qt.gtimg.cn/q="+",".join(batch)
        try:
            text=fetch.http_get(url,"gb18030",retries=2,timeout=15)
            extra.update({k:v for k,v in quote_records(text,day,fetched_at=iso(),source=url).items() if k in batch})
        except Exception as exc:errors.append({"symbols":batch,"reason":type(exc).__name__})
    current.update(extra)
    write(data/"sector_quotes"/(day+".json"),{"trade_date":day,"fetched_at":iso(),"rows":{k:v for k,v in current.items() if k not in base_codes}})
    market_path=data/"history/market.csv"
    if market_path.is_file():
        with market_path.open(encoding="utf-8-sig") as handle:days=sorted({r["date"] for r in csv.DictReader(handle) if r["date"]<=day})[-5:]
    else:days=[]
    history={d:snapshot_rows(data,d) for d in days}
    for d in days:
        for code,row in read(data/"sector_quotes"/(d+".json"),{}).get("rows",{}).items():
            if row.get("trade_date")==d:history[d].setdefault(code,row)
    summary=sector_summary(membership,current,history,days,day,iso());summary["collection_errors"]=errors
    write(data/"sector_context.json",summary)
    return summary

def merge_research(bundle,sectors,report,at):
    """Add a current observation layer; retain old sectors, four tracks and cards."""
    if not isinstance(bundle,dict):raise ValueError("research payload must be an object")
    return {**bundle,"source_research_generated_at":bundle.get("source_research_generated_at",bundle.get("generated_at")),"generated_at":at,
            "current_market_sectors":sectors,"platform_refresh":report}

def build(data,site,native):
    native.build_site(Path(data),Path(site));data=Path(data);site=Path(site)
    sectors=read(data/"sector_context.json",{"status":"pending","rows":[],"market_date":None,"note":"板块尚未完成同步。"})
    report=read(data/"platform_refresh.json",{"status":"pending","components":{},"reason":"no synchronized refresh record"})
    write(site/"data/sector_context.json",sectors);write(site/"data/platform_refresh.json",report)
    path=site/"research-data/research.json"
    if path.exists():write(path,merge_research(read(path),sectors,report,iso()))

def synchronize(data,site,*,native,fetch,membership,mode="daily",target=None,out=None):
    data=Path(data);site=Path(site);before=fingerprint(ROOT);started=iso();out=Path(out or ROOT/"out");out.mkdir(parents=True,exist_ok=True)
    if mode=="build":build(data,site,native);return {"status":"built","data_advanced":False}
    f_error=None;sector_error=None;result=None;sectors=None
    with throttled(fetch) as transport:
        try:result=native.run_daily(SimpleNamespace(data=str(data),date=target,dry_run=False))
        except Exception as exc:f_error=type(exc).__name__+": "+str(exc)[:400]
        latest=read(data/"latest.json",{});day=latest.get("date")
        if day:
            try:sectors=collect_sectors(data,latest,membership,fetch)
            except Exception as exc:sector_error=type(exc).__name__+": "+str(exc)[:300]
        else:sector_error="F export missing"
    previous=read(data/"sector_context.json",{})
    if sectors is None:sectors=previous
    f_ok=not f_error and result and result.get("status") in ("ok","skip") and result.get("date")==day
    s_ok=not sector_error and sectors.get("status")=="ok" and sectors.get("market_date")==day
    report={"schema_version":1,"status":"ok" if f_ok and s_ok else "partial","started_at":started,"completed_at":iso(),"target_trade_date":day,
            "workflow_run_id":os.environ.get("GITHUB_RUN_ID"),"components":{"f_market":{"status":"ok" if f_ok else "error","market_date":day,"generated_at":latest.get("generated_at"),"reason":f_error,"native_result":result.get("status") if result else None},
              "sectors":{"status":"ok" if s_ok else "pending","market_date":sectors.get("market_date"),"as_of":sectors.get("as_of"),"reason":sector_error,"mapped_stocks":sectors.get("mapped_stocks"),"valid_price_count":sectors.get("valid_price_count")}},
            "transport_requests":transport.requests,"minimum_interval_seconds":transport.interval,"external_llm_http_calls":0,"actual_trade_writes":0,"strategy_parameters_changed":False,
            "note":"仅推进原F行情与独立板块观察；研究卡片、原审核、技术价位、真实账户和冻结历史保留各自时点。"}
    after=fingerprint(ROOT)
    if before!=after:raise RuntimeError("protected native engine or live inputs changed")
    report["protected_inputs_unchanged"]=True;write(data/"platform_refresh.json",report);write(out/"platform_refresh.json",report)
    build(data,site,native);(out/"result.txt").write_text("ok" if f_ok else "partial",encoding="utf-8")
    return report

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument("--data",required=True);parser.add_argument("--site",required=True);parser.add_argument("--out",default="out")
    parser.add_argument("--mode",choices=("daily","build"),default="daily");parser.add_argument("--date");parser.add_argument("--workspace-root",default=str(ROOT));args=parser.parse_args()
    boundary=Path(args.workspace_root).resolve();data=Path(args.data).resolve();site=Path(args.site).resolve();out=Path(args.out).resolve()
    # native build_site recursively replaces only this explicitly checked output.
    if any(not path.is_relative_to(boundary) or path==boundary for path in (data,site,out)) or site==data or site.is_relative_to(data) or data.is_relative_to(site):raise ValueError("unsafe data/site/output boundary")
    if (site/"engine").exists() or (site/".git").exists() or (site/"live/trades.csv").exists():raise ValueError("site replacement contains protected input")
    data.mkdir(parents=True,exist_ok=True);lock=data/".platform-refresh.lock"
    descriptor=os.open(lock,os.O_CREAT|os.O_EXCL|os.O_WRONLY)
    try:
        os.write(descriptor,str(os.getpid()).encode());os.close(descriptor)
        membership=read(ROOT/"research/industry_membership.json",{})
        native,fetch=native_modules();report=synchronize(data,site,native=native,fetch=fetch,membership=membership,mode=args.mode,target=args.date,out=out)
    finally:lock.unlink()
    print(json.dumps(report,ensure_ascii=False,allow_nan=False));return 0

if __name__=="__main__":raise SystemExit(main())
