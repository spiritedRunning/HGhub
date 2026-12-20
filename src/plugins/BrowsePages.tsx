import { isMobile } from "../environment";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useHost } from "./HostContext";
import { pluginError, type InstalledPlugin } from "./client";
import { usePluginRequests } from "./usePluginRequests";
import type { Category, Filter, FilterOption, MediaItem, Page, Section } from "./protocol";
import MediaCards, {MediaRow} from "./MediaCards";
import type { OpenSection } from "./SectionPage";
import { mergeSearch, type SearchHit } from "./searchModel";
import { PageLoadMore, usePagedPlugin } from "./usePagedPlugin";
import { clearMetadataCache, peekStaleMetadata } from "./metadataCache";
import SearchPosters from "./SearchPosters";
import { CAT_ICONS, IGrid, IChevR, IBack, ISearch, IClose, ISettings, IFireF, IReplay } from "../icons";

// Cache fulfilled metadata only. A view owns its in-flight request and may cancel it.
const categoryTrees = new Map<string, { revision: string; tree: Category[] }>();

export type OpenMedia = (pluginId:string,mediaId:string)=>void;
export function BrowseFrame({title,children,tools,onBack}:{title:string;children:React.ReactNode;tools?:React.ReactNode;onBack?:()=>void}) {
  return <div className={"hpp-page refined-page"+(isMobile?" refined-mobile":"")}><header className="hpp-header" style={isMobile?{paddingTop:"calc(var(--sat, 0px) + 10px)",paddingBottom:12,paddingLeft:12,paddingRight:16,gap:8}:undefined}>{onBack&&<button type="button" aria-label="返回" onClick={onBack} style={{padding:6}} className="shrink-0 pressable"><IBack size={20}/></button>}<div className="flex-1 min-w-0"><h1 className="truncate whitespace-nowrap" style={isMobile?{fontSize:16,fontWeight:600,lineHeight:"22px"}:undefined}>{title}</h1></div><div className="hpp-header-tools" style={{flex:"0 0 auto",marginLeft:"auto"}}>{tools}</div></header><div className="hpp-scroll"><div className="hpp-content">{children}</div></div></div>;
}
export function Notice({error}:{error:string}){return error?<p role="alert" className="hpp-error">{error}</p>:null;}
export function SourcesLoadingBanner({label="正在加载片源插件…",sub="首次启动正在初始化内置片源，请稍候"}:{label?:string;sub?:string}) {
  return <div role="status" aria-label={label} className="rounded-(--r-md) bg-s2/90 p-4 mb-4 elev-1">
    <div className="flex items-center gap-3">
      <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-s3">
        <span className="w-4 h-4 spinner"/>
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold text-on leading-tight">{label}</div>
        <div className="text-[11px] text-mut mt-0.5 leading-snug">{sub}</div>
      </div>
    </div>
    <div className="hpp-progress-track mt-3"><div className="hpp-progress-fill"/></div>
  </div>;
}
export function SourcesLoadingView() {
  return <div className="py-4">
    <SourcesLoadingBanner/>
    <div className="hpp-preview-skeleton">{Array.from({length:6},(_,i)=><span className="hpp-skeleton" key={i}/>)}</div>
  </div>;
}
export function EmptySources({manage}:{manage:()=>void}) {
  const {ready}=useHost();
  if(!ready)return <SourcesLoadingView/>;
  return <div className="hpp-empty"><h2>从一个插件开始</h2><p>导入你选择的数据源，发现影视、短剧与更多内容。</p><button className="primary" onClick={manage}>管理插件</button></div>;
}
function Scope({kind,plugins}:{kind:"home"|"search";plugins:InstalledPlugin[]}) {
  const {prefs,setPrefs}=useHost(),mode=kind==="home"?prefs.homeMode:prefs.searchMode,ids=kind==="home"?prefs.homeIds:prefs.searchIds;
  const update=(mode:string,ids:string[])=>setPrefs(kind==="home"?{homeMode:mode as typeof prefs.homeMode,homeIds:ids}:{searchMode:mode as typeof prefs.searchMode,searchIds:ids});
  return <div className="hpp-scope"><div className="refined-scope-segments" aria-label="搜索范围"><span>搜索范围</span>{([["all","综合"],["single","单个来源"],["multiple","多个来源"]] as const).map(([value,label])=><button key={value} aria-pressed={mode===value} onClick={()=>update(value,ids.length?ids:plugins.slice(0,1).map(p=>p.meta.id))}>{label}</button>)}</div><label className="refined-scope-select">{kind==="home"?"首页来源":"搜索范围"}<select aria-label={kind==="home"?"首页来源":"搜索范围"} value={mode} onChange={e=>update(e.target.value,ids.length?ids:plugins.slice(0,1).map(p=>p.meta.id))}><option value="all">综合</option><option value="single">单个插件</option><option value="multiple">多个插件</option></select></label>{mode!=="all"&&plugins.map(p=>{const checked=ids.includes(p.meta.id);return <label key={p.meta.id} className={checked?"hpp-scope-option is-checked":"hpp-scope-option"}><input type={mode==="single"?"radio":"checkbox"} name={`${kind}-scope`} checked={checked} onChange={e=>update(mode,mode==="single"?[p.meta.id]:e.target.checked?[...ids,p.meta.id]:ids.filter(id=>id!==p.meta.id))}/>{p.meta.name}</label>;})}</div>;
}
export function PluginRecommendations({plugin,categoryId,categoryLabel,open,openSection,onBack}:{plugin:InstalledPlugin;categoryId?:string;categoryLabel?:string;open:OpenMedia;openSection:OpenSection;onBack:()=>void}) {
  const [refresh,setRefresh]=useState(0);
  const title=(categoryLabel?`${categoryLabel} · `:`${plugin.meta.name} · `)+"热门更新";
  return <BrowseFrame title={title} onBack={onBack} tools={<button type="button" aria-label="刷新" onClick={()=>setRefresh(n=>n+1)} style={{width:32,height:32,padding:0,borderRadius:9999}} className="bg-s3 text-on flex items-center justify-center shrink-0 pressable"><IReplay size={16}/></button>}>{categoryId?<CategoryHotList plugin={plugin} categoryId={categoryId} open={open} refreshToken={refresh}/>:<HomeSource plugin={plugin} open={open} openSection={openSection} refreshToken={refresh}/>}</BrowseFrame>;
}
function CategoryHotList({plugin:p,categoryId,open,refreshToken}:{plugin:InstalledPlugin;categoryId:string;open:OpenMedia;refreshToken:number}) {
  const list=usePagedPlugin<MediaItem>({plugin:p,method:"catalog.list",args:{categoryId}}),lastRefresh=useRef(refreshToken);
  useEffect(()=>{if(lastRefresh.current!==refreshToken){lastRefresh.current=refreshToken;list.refresh();}},[refreshToken]);
  return <section className="hpp-home-source" aria-label={p.meta.name+"的热门更新"}><Notice error={list.error||list.warning}/>{list.error&&<button onClick={list.retry}>重试 {p.meta.name}</button>}{list.busy&&!list.page?<SourceLoadingBar label={p.meta.name}/>:<MediaCards pluginId={p.meta.id} items={list.page?.items||[]} open={i=>open(p.meta.id,i.id)}/>}<PageLoadMore next={list.page?.next} busy={list.busy} error={list.error} more={list.more}/></section>;
}
function HomeSource({plugin:p,open,openSection,refreshToken}:{plugin:InstalledPlugin;open:OpenMedia;openSection:OpenSection;refreshToken:number}) {
  const list=usePagedPlugin<Section>({plugin:p,method:"home.getSections",limit:20}),lastRefresh=useRef(refreshToken);
  useEffect(()=>{if(lastRefresh.current!==refreshToken){lastRefresh.current=refreshToken;list.refresh();}},[refreshToken]);
  return <section className="hpp-home-source" aria-label={p.meta.name+"的推荐"}><Notice error={list.error||list.warning}/>{list.error&&<button onClick={list.retry}>重试 {p.meta.name}</button>}{list.busy&&!list.page&&<div className="hpp-skeleton" aria-label="正在加载推荐"/>}
    {list.page?.items.filter(s=>s.items.length>0).map(s=><HomeSection key={s.id} plugin={p} section={s} open={open} openSection={openSection}/>)}
    {list.page?.next&&<PageLoadMore next={list.page.next} busy={list.busy} error={list.error} more={list.more} label={"更多推荐分区 · "+p.meta.name}/>}
  </section>;
}
function HomeSection({plugin:p,section:s,open,openSection}:{plugin:InstalledPlugin;section:Section;open:OpenMedia;openSection:OpenSection}) {
  const layout=s.layout==="banner"?"banner":"grid";
  return <section className={`hpp-section hpp-layout-${layout}`}><div className="hpp-section-title"><h2>{s.title||"推荐"}<small>{p.meta.name}</small></h2>{s.more&&p.methods.includes("home.listSection")&&<button onClick={()=>openSection(p.meta.id,s.id,s.title)}>查看更多</button>}</div><MediaCards pluginId={p.meta.id} items={s.items} landscape={s.layout==="banner"||s.imageAspect==="landscape"} open={i=>open(p.meta.id,i.id)}/></section>;
}
export function FilterControls({filters,values,change}:{filters:Filter[];values:Record<string,string[]>;change:(v:Record<string,string[]>)=>void}) {
  return <div className="hpp-filters browse-filters">{filters.map(f=><fieldset key={f.id}><legend>{f.label}</legend>{f.options.map(o=>{const checked=(values[f.id]||[]).includes(o.id);return <label key={o.id} className={checked?"is-checked":undefined}><input type={f.multiple?"checkbox":"radio"} name={`filter-${f.id}`} checked={checked} onChange={e=>change({...values,[f.id]:f.multiple?e.target.checked?[...(values[f.id]||[]),o.id]:(values[f.id]||[]).filter(id=>id!==o.id):[o.id]})}/>{o.label}</label>;})}<button type="button" aria-pressed={!values[f.id]?.length} onClick={()=>change({...values,[f.id]:[]})}>不限</button></fieldset>)}</div>;
}
type RegionSourceItem = { key: string; plugin: InstalledPlugin; label: string; lockedCategoryId?: string };
type RegionTab = { id: string; label: string; badge?: string; sources: RegionSourceItem[] };
type CountEntry = { count: number; exact: boolean };
const COUNT_STORAGE_KEY = "hpp.categoryCounts.v1";
function loadSavedCounts(): Record<string, CountEntry> {
  try {
    const raw = localStorage.getItem(COUNT_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function PluginCategory({open,manage,openContent}:{open:OpenMedia;manage:()=>void;openContent?:(kind:"live"|"articles"|"feed"|"recommendations",pluginId:string,categoryId?:string,categoryLabel?:string)=>void}) {
  const {sources,ready}=useHost(),available=sources.filter(p=>["catalog.getCategories","home.getSections","live.resolve","articles.list","feed.list"].some(m=>p.methods.includes(m)));
  const pluginsBusy=!ready;
  const byId=new Map(available.map(p=>[p.meta.id,p]));
  const tabs: RegionTab[]=[];
  const hanjutv=byId.get("hanjutv"),hanxiaoquan=byId.get("hanxiaoquan"),koreatv=byId.get("koreatv"),huangguo=byId.get("hghub.huangguo"),hanime=byId.get("hanime"),hanimeJavchu=byId.get("hanime-javchu");

  if(huangguo){
    tabs.push({
      id:"region:ai-adult",
      label:"AI成人",
      badge:"黄果短剧",
      sources:[
        {key:"ai-adult:duanju",plugin:huangguo,label:"AI 短剧",lockedCategoryId:"ai-duanju"},
        {key:"ai-adult:manju",plugin:huangguo,label:"AI 漫剧",lockedCategoryId:"ai-manju"},
      ],
    });
  }

  if(hanime)tabs.push({id:"region:hanime",label:"H漫",badge:"Hanime1",sources:[{key:"hanime:hanime",plugin:hanime,label:"Hanime1"}]});
  if(hanimeJavchu)tabs.push({id:"region:av",label:"AV",badge:"JavChu",sources:[{key:"av:javchu",plugin:hanimeJavchu,label:"AV线路"}]});

  const krSources: RegionSourceItem[]=[];
  if(hanjutv)krSources.push({key:"kr:hanjutv",plugin:hanjutv,label:"韩剧TV",lockedCategoryId:"2"});
  if(hanxiaoquan)krSources.push({key:"kr:hanxiaoquan",plugin:hanxiaoquan,label:"韩小圈",lockedCategoryId:"1"});
  if(koreatv)krSources.push({key:"kr:koreatv",plugin:koreatv,label:"韩剧达达"});
  if(krSources.length)tabs.push({id:"region:kr",label:"韩剧",badge:krSources.length>1?`${krSources.length}源`:krSources[0].label,sources:krSources});

  if(hanjutv){
    tabs.push({id:"region:jp",label:"日剧",badge:"韩剧TV",sources:[{key:"jp:hanjutv",plugin:hanjutv,label:"韩剧TV",lockedCategoryId:"14"}]});
    tabs.push({id:"region:th",label:"泰剧",badge:"韩剧TV",sources:[{key:"th:hanjutv",plugin:hanjutv,label:"韩剧TV",lockedCategoryId:"13"}]});
    tabs.push({id:"region:us",label:"美剧",badge:"韩剧TV",sources:[{key:"us:hanjutv",plugin:hanjutv,label:"韩剧TV",lockedCategoryId:"15"}]});
    tabs.push({id:"region:cn",label:"国剧",badge:"韩剧TV",sources:[{key:"cn:hanjutv",plugin:hanjutv,label:"韩剧TV",lockedCategoryId:"16"}]});
  }

  const movieSources: RegionSourceItem[]=[];
  if(hanjutv)movieSources.push({key:"movie:hanjutv",plugin:hanjutv,label:"韩剧TV",lockedCategoryId:"1"});
  if(hanxiaoquan)movieSources.push({key:"movie:hanxiaoquan",plugin:hanxiaoquan,label:"韩小圈",lockedCategoryId:"2"});
  if(movieSources.length)tabs.push({id:"region:movie",label:"电影",badge:movieSources.length>1?`${movieSources.length}源`:movieSources[0].label,sources:movieSources});

  const animeSources: RegionSourceItem[]=[];
  if(hanjutv)animeSources.push({key:"anime:hanjutv",plugin:hanjutv,label:"韩剧TV",lockedCategoryId:"3"});
  if(hanxiaoquan)animeSources.push({key:"anime:hanxiaoquan",plugin:hanxiaoquan,label:"韩小圈",lockedCategoryId:"4"});
  if(animeSources.length)tabs.push({id:"region:anime",label:"动漫",badge:animeSources.length>1?`${animeSources.length}源`:animeSources[0].label,sources:animeSources});

  const varietySources: RegionSourceItem[]=[];
  if(hanjutv)varietySources.push({key:"variety:hanjutv",plugin:hanjutv,label:"韩剧TV",lockedCategoryId:"4"});
  if(hanxiaoquan)varietySources.push({key:"variety:hanxiaoquan",plugin:hanxiaoquan,label:"韩小圈",lockedCategoryId:"3"});
  if(varietySources.length)tabs.push({id:"region:variety",label:"综艺",badge:varietySources.length>1?`${varietySources.length}源`:varietySources[0].label,sources:varietySources});

  if(hanjutv)tabs.push({id:"region:short",label:"AI短剧",badge:"韩剧TV",sources:[{key:"short:hanjutv",plugin:hanjutv,label:"韩剧TV",lockedCategoryId:"5"}]});

  const handled=new Set(["hanjutv","hanxiaoquan","koreatv","hghub.huangguo","hanime","hanime-javchu"]);
  for(const p of available)if(!handled.has(p.meta.id))tabs.push({id:`plugin:${p.meta.id}`,label:p.meta.name,sources:[{key:`plugin:${p.meta.id}`,plugin:p,label:p.meta.name}]});

  const [selectedTab,setSelectedTab]=useState("");
  const [subChoice,setSubChoice]=useState<Record<string,string>>({});
  const [categoryQueryByKey,setCategoryQueryByKey]=useState<Record<string,string>>({});
  const [refreshRound,setRefreshRound]=useState(0);
  const [visited,setVisited]=useState<string[]>([]);
  const [counts,setCounts]=useState<Record<string,CountEntry>>(()=>loadSavedCounts());
  const scrollRef=useRef<HTMLDivElement>(null);
  const scrollByKey=useRef<Record<string,number>>({});
  const activeTab=tabs.find(t=>t.id===selectedTab)||tabs[0];
  const activeSource=activeTab?(activeTab.sources.find(s=>s.key===subChoice[activeTab.id])||activeTab.sources[0]):undefined;
  const activeQuery=activeSource?(categoryQueryByKey[activeSource.key]||""):"";
  const current=activeSource?.plugin;
  const activeCountKey=activeSource?`${activeSource.key}:${activeSource.plugin.revision}`:"";
  const activeCount=activeCountKey?counts[activeCountKey]:undefined;
  const recordCount=(cacheKey:string,entry:CountEntry)=>{
    setCounts(prev=>{
      if(prev[cacheKey])return prev;
      const next={...prev,[cacheKey]:entry};
      try{localStorage.setItem(COUNT_STORAGE_KEY,JSON.stringify(next));}catch{}
      return next;
    });
  };

  useLayoutEffect(()=>{
    const el=scrollRef.current;
    if(!el||!activeSource)return;
    el.scrollTop=scrollByKey.current[activeSource.key]??0;
  },[activeSource?.key,refreshRound]);

  useEffect(()=>{
    if(!activeSource)return;
    setVisited(prev=>prev.includes(activeSource.key)?prev:[...prev,activeSource.key]);
    window.dispatchEvent(new CustomEvent("hpp.retryBroken",{detail:{pluginId:activeSource.plugin.meta.id}}));
  },[activeSource?.key]);

  const allSourceItems=tabs.flatMap(t=>t.sources);
  const mountedItems=allSourceItems.filter(s=>s.plugin.methods.includes("catalog.getCategories")&&(s.key===activeSource?.key||visited.includes(s.key)));
  const extraEntries=current&&openContent?([['recommendations','home.getSections','热门更新'],['live','live.resolve','直播'],['articles','articles.list','图文']] as const).filter(([,method])=>current.methods.includes(method)):[];

  return <div className={"hpp-page hpp-category-page refined-page"+(isMobile?" refined-mobile":"")}><header className="shrink-0 px-4 pb-1.5 flex items-center gap-2" style={{paddingTop:"calc(var(--sat,0px) + 8px)"}}>{!!extraEntries.length&&<div className="flex items-center gap-1.5 shrink-0">{extraEntries.map(([kind,,label])=><button key={kind} type="button" aria-label={label+" · "+current!.meta.name} onClick={()=>openContent!(kind,current!.meta.id,activeSource?.lockedCategoryId,activeTab?.label)} style={{height:32,padding:"0 12px",borderRadius:9999}} className="inline-flex items-center gap-1 text-xs bg-s3 text-on/90 shrink-0 pressable">{kind==="recommendations"&&<IFireF size={12}/>}{label}</button>)}</div>}{current?<div className="hpp-search flex-1 min-w-0 h-8 px-3 rounded-full bg-s3 flex items-center gap-1.5"><ISearch size={14} className="text-mut shrink-0"/><input type="text" inputMode="search" enterKeyHint="search" aria-label={activeTab?`在「${activeTab.label}」中搜索`:"搜索当前分类"} placeholder={activeTab?`搜索${activeTab.label}…`:"搜索当前分类…"} value={activeQuery} onChange={e=>activeSource&&setCategoryQueryByKey(prev=>({...prev,[activeSource.key]:e.target.value}))} className="flex-1 min-w-0 bg-transparent border-0 p-0 appearance-none text-[12.5px] text-on placeholder:text-mut outline-none" style={{WebkitAppearance:"none",padding:0}}/>{activeQuery&&<button type="button" aria-label="清空分类搜索" onClick={()=>activeSource&&setCategoryQueryByKey(prev=>({...prev,[activeSource.key]:""}))} className="w-5 h-5 rounded-full flex items-center justify-center text-mut hover:text-on shrink-0 pressable"><IClose size={13}/></button>}</div>:<div className="flex-1"/>}<button type="button" aria-label="刷新" onClick={()=>{clearMetadataCache();setCounts({});try{localStorage.removeItem(COUNT_STORAGE_KEY);}catch{}scrollByKey.current={};setVisited(activeSource?[activeSource.key]:[]);setRefreshRound(v=>v+1);}} style={{width:32,height:32,padding:0,borderRadius:9999}} className="bg-s3 text-on flex items-center justify-center shrink-0 pressable"><IReplay size={16}/></button></header><CategorySourceTabs tabs={tabs} selectedId={activeTab?.id} select={setSelectedTab}/>{activeTab&&activeTab.sources.length>1&&<div className="shrink-0 px-4 pt-1 pb-1.5 flex items-center gap-2 overflow-x-auto"><span className="text-[11px] text-mut shrink-0">片源</span>{activeTab.sources.map(s=>{const active=s.key===activeSource?.key;return <button key={s.key} type="button" aria-pressed={active} onClick={()=>setSubChoice(prev=>({...prev,[activeTab.id]:s.key}))} style={active?{background:"var(--p-on)",color:"var(--p-bg)"}:{background:"var(--p-s3)",color:"var(--p-on)"}} className={`px-3 py-1 rounded-full text-xs shrink-0 transition-colors pressable ${active?"font-semibold":""}`}>{s.label}</button>;})}</div>}{activeCount&&<div className="shrink-0 px-4 pt-0.5 pb-1 text-[11px] text-mut">{activeCount.exact?`当前分类 · 共 ${activeCount.count.toLocaleString()} 部剧集`:`当前分类 · 已统计 ${activeCount.count.toLocaleString()}+ 部剧集`}</div>}<div ref={scrollRef} onScroll={e=>{if(activeSource)scrollByKey.current[activeSource.key]=e.currentTarget.scrollTop;}} className="hpp-scroll"><div className="hpp-content">
    {pluginsBusy&&current&&<SourcesLoadingBanner label="正在同步其余片源…" sub="已就绪的分类可立即浏览，其余插件加载完成后会自动显示"/>}
    {!current?<EmptySources manage={manage}/>:current.methods.includes("catalog.getCategories")?mountedItems.map(s=>{const cKey=`${s.key}:${s.plugin.revision}`;const isActive=s.key===activeSource?.key;const q=categoryQueryByKey[s.key]||"";return <div key={cKey+":"+refreshRound} hidden={!isActive}>{s.lockedCategoryId?<CategorySource plugin={s.plugin} open={open} initialCategory={s.lockedCategoryId} lockedCategoryId={s.lockedCategoryId} loadingLabel={`${activeTab?.label||""} · ${s.label}`} isActive={isActive} filterQuery={q} onCount={entry=>recordCount(cKey,entry)}/>:<CategoryOverview plugin={s.plugin} open={open} filterQuery={q} onCount={entry=>recordCount(cKey,entry)}/>}</div>;}):<p className="hpp-muted">选择上方入口开始浏览。</p>}
  </div></div></div>;
}
function CategorySourceTabs({tabs,selectedId,select}:{tabs:Array<{id:string;label:string;badge?:string}>;selectedId?:string;select:(id:string)=>void}) {
  const strip=useRef<HTMLElement>(null), [edges,setEdges]=useState({left:false,right:false});
  useEffect(()=>{
    if(isMobile)return;
    const el=strip.current!;
    const measure=()=>setEdges({left:el.scrollLeft>1,right:el.scrollLeft+el.clientWidth<el.scrollWidth-1});
    const wheel=(event:WheelEvent)=>{
      if(event.ctrlKey||Math.abs(event.deltaX)>=Math.abs(event.deltaY)||el.scrollWidth<=el.clientWidth)return;
      event.preventDefault();
      el.scrollLeft+=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?el.clientWidth:1);
    };
    const observer=new ResizeObserver(measure);
    observer.observe(el);for(const child of el.children)observer.observe(child);
    el.addEventListener("scroll",measure);el.addEventListener("wheel",wheel,{passive:false});measure();
    return()=>{observer.disconnect();el.removeEventListener("scroll",measure);el.removeEventListener("wheel",wheel);};
  },[tabs.map(t=>t.id).join("|")]);
  useEffect(()=>{
    const id=requestAnimationFrame(()=>{
      const nav=strip.current, btn=nav?.querySelector('[aria-pressed="true"]') as HTMLElement|null;
      if(!nav||!btn)return;
      const left=btn.offsetLeft, right=left+btn.offsetWidth;
      if(left<nav.scrollLeft)nav.scrollTo({left:Math.max(0,left-16),behavior:"auto"});
      else if(right>nav.scrollLeft+nav.clientWidth)nav.scrollTo({left:right-nav.clientWidth+16,behavior:"auto"});
    });
    return ()=>cancelAnimationFrame(id);
  },[selectedId]);
  const nav=<nav ref={strip} className="hpp-provider-tabs" aria-label="分类片源">{tabs.map(t=><button aria-label={t.badge?`${t.label}（${t.badge}）`:t.label} aria-pressed={selectedId===t.id} className={selectedId===t.id?"selected":""} key={t.id} onClick={()=>select(t.id)}><span className="category-source-glyph" aria-hidden="true">{t.label.slice(0,1)}</span><span>{t.label}</span>{t.badge&&<small className="ml-1 opacity-65 text-[10px] font-normal">· {t.badge}</small>}</button>)}</nav>;
  if(isMobile)return nav;
  const move=(direction:number)=>strip.current!.scrollBy({left:direction*strip.current!.clientWidth*.8,behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
  return <div className="category-source-bar" data-overflow={edges.left||edges.right}><button className="category-scroll-arrow" aria-label="向前滚动片源" disabled={!edges.left} onClick={()=>move(-1)}><IBack size={18}/></button>{nav}<button className="category-scroll-arrow" aria-label="向后滚动片源" disabled={!edges.right} onClick={()=>move(1)}><IChevR size={18}/></button></div>;
}
function SourceLoadingBar({label}:{label:string}) {
  return <div className="py-6 px-1" role="status" aria-label={`正在加载${label}片源`}>
    <div className="flex items-center justify-between text-xs text-mut mb-2">
      <span>正在加载「{label}」片源…</span>
      <span>请稍候</span>
    </div>
    <div className="hpp-progress-track mb-4"><div className="hpp-progress-fill"/></div>
    <div className="hpp-preview-skeleton">{Array.from({length:6},(_,i)=><span className="hpp-skeleton" key={i}/>)}</div>
  </div>;
}
function matchesCategoryFilter(item:MediaItem,query:string){
  const q=query.trim().toLocaleLowerCase();
  if(!q)return true;
  const text=[item.title,item.badge,...(item.tags||[]),item.author?.name].filter(Boolean).join(" ").toLocaleLowerCase();
  return text.includes(q);
}
function CategoryOverview({plugin,open,filterQuery="",onCount}:{plugin:InstalledPlugin;open:OpenMedia;filterQuery?:string;onCount?:(entry:CountEntry)=>void}) {
  const request=usePluginRequests(),[tree,setTree]=useState<Category[]>([]),[selected,setSelected]=useState<Category|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(true),[attempt,setAttempt]=useState(0);
  const perCat=useRef<Record<string,CountEntry>>({});
  const reportCat=(id:string,entry:CountEntry)=>{
    perCat.current[id]=entry;
    if(!onCount||!tree.length)return;
    const vals=Object.values(perCat.current);
    if(vals.length<tree.length)return;
    const sum=vals.reduce((a,b)=>a+b.count,0);
    const allExact=vals.every(v=>v.exact);
    onCount({count:sum,exact:allExact});
  };
  useEffect(()=>{
    let live=true;setError("");
    const cached=peekStaleMetadata<Category[]>(plugin,"catalog.getCategories",{});
    if(cached){setTree(cached.value);setBusy(false);if(!cached.isStale&&attempt===0)return()=>{live=false;};}
    else setBusy(true);
    void request.read<Category[]>(plugin,"catalog.getCategories",{},attempt>0||!!cached?.isStale).then(nextTree=>{if(live)setTree(nextTree);}).catch(e=>{if(live&&!cached)setError(pluginError(e));}).finally(()=>{if(live)setBusy(false);});
    return()=>{live=false;request.cancelAll();};
  },[plugin.meta.id,plugin.revision,attempt,request]);
  const content=selected?<><button className="hpp-back" onClick={()=>setSelected(null)}><IBack size={17}/>全部分类</button><h2>{selected.label}</h2><CategorySource key={selected.id} plugin={plugin} open={open} initialCategory={selected.id} filterQuery={filterQuery}/></>:<><Notice error={error}/>{busy&&!tree.length?<SourceLoadingBar label={plugin.meta.name}/>:tree.map(category=><CategoryPreview key={category.id} plugin={plugin} category={category} open={open} filterQuery={filterQuery} all={()=>setSelected(category)} onCount={entry=>reportCat(category.id,entry)}/>)}{!busy&&!error&&!tree.length&&<div className="hpp-empty"><IGrid size={36}/><h2>这里还没有分类</h2><p>片源暂未提供分类内容。</p></div>}{!!tree.length&&<p className="hpp-end-note">— 已展示全部分类 —</p>}</>;
  return <div className="refined-category-layout"><aside className="refined-category-directory"><h2>分类目录</h2><nav aria-label="分类目录"><button aria-pressed={!selected} onClick={()=>setSelected(null)}><IGrid size={18}/>全部概览</button>{tree.map(c=><button key={c.id} aria-pressed={selected?.id===c.id} onClick={()=>setSelected(c)}><span><strong>{c.label}</strong><small>{c.children?.map(child=>child.label).join(" · ")}</small></span><IChevR size={14}/></button>)}</nav></aside><div className="refined-category-results">{content}</div></div>;
}
function CategoryPreview({plugin,category,open,all,filterQuery="",onCount}:{plugin:InstalledPlugin;category:Category;open:OpenMedia;all:()=>void;filterQuery?:string;onCount?:(entry:CountEntry)=>void}) {
  const list=usePagedPlugin<MediaItem>({plugin,method:"catalog.list",args:{categoryId:category.children?.[0]?.id||category.id},limit:8});
  useEffect(()=>{
    if(!onCount||!list.page)return;
    const total=list.page.total;
    if(typeof total==="number"&&total>0)onCount({count:total,exact:true});
    else if(list.page.items.length)onCount({count:list.page.items.length,exact:!list.page.next});
  },[list.page?.items.length,list.page?.total,list.page?.next]);
  const allItems=list.page?.items||[];
  const filteredItems=filterQuery.trim()?allItems.filter(item=>matchesCategoryFilter(item,filterQuery)):allItems;
  if(filterQuery.trim()&&!list.busy&&!filteredItems.length)return null;
  const Icon=CAT_ICONS[category.label]||IGrid;
  return <section className="hpp-category-preview legacy-category-preview mb-5" aria-label={category.label}>
    <button onClick={all} className="legacy-category-heading w-full flex items-center gap-2.5 mb-2.5 text-left pressable group"><span className="w-[36px] h-[36px] rounded-(--r-sm) tonal flex items-center justify-center shrink-0 text-primary"><Icon size={19} strokeWidth={1.9}/></span><span className="flex-1 min-w-0"><span className="block text-[15.5px] font-semibold text-on leading-tight">{category.label}</span><span className="block text-[10.5px] text-mut mt-0.5 truncate">{category.children?.map(c=>c.label).join(" · ")||plugin.meta.name}</span></span><span className="flex items-center gap-0.5 text-[11.5px] text-mut">全部<IChevR size={14}/></span></button>
    <Notice error={list.error}/>{list.error&&<button onClick={list.retry}>重试 {category.label}</button>}
    {list.busy&&!list.page?<div className="hpp-preview-skeleton">{Array.from({length:6},(_,i)=><span className="hpp-skeleton" key={i}/>)}</div>:<div className="hpp-preview-strip scroll-x flex gap-2.5 snap-x"><MediaRow pluginId={plugin.meta.id} items={filteredItems} open={item=>open(plugin.meta.id,item.id)}/></div>}
    {!list.busy&&!list.error&&!filteredItems.length&&<p className="hpp-muted">暂无内容</p>}
  </section>;
}
function CategorySource({plugin:p,open,initialCategory,lockedCategoryId,loadingLabel,isActive,filterQuery="",onCount}:{plugin:InstalledPlugin;open:OpenMedia;initialCategory?:string;lockedCategoryId?:string;loadingLabel?:string;isActive?:boolean;filterQuery?:string;onCount?:(entry:CountEntry)=>void}) {
  const metadata=usePluginRequests(),[tree,setTree]=useState<Category[]>([]),[category,setCategory]=useState(lockedCategoryId||""),[error,setError]=useState(""),[filters,setFilters]=useState<Filter[]>([]),[sorts,setSorts]=useState<FilterOption[]>([]),[values,setValues]=useState<Record<string,string[]>>({}),[sort,setSort]=useState("");
  const list=usePagedPlugin<MediaItem>({plugin:p,method:"catalog.list",args:{categoryId:category,filters:values,sort:sort||undefined},enabled:!!category});
  useEffect(()=>{
    if(isActive&&list.error&&!list.busy)list.retry();
  },[isActive]);
  useEffect(()=>{
    if(!onCount||!list.page)return;
    const total=list.page.total;
    if(typeof total==="number"&&total>0)onCount({count:total,exact:true});
    else if(list.page.items.length)onCount({count:list.page.items.length,exact:!list.page.next});
  },[list.page?.items.length,list.page?.total,list.page?.next]);
  useEffect(()=>{
    if(lockedCategoryId){setCategory(lockedCategoryId);return;}
    let live=true;
    const cached=peekStaleMetadata<Category[]>(p,"catalog.getCategories",{});
    const apply=(r:Category[])=>{setTree(r);const selected=r.find(c=>c.id===initialCategory);setCategory(prev=>prev&&r.some(c=>c.id===prev||c.children?.some(ch=>ch.id===prev))?prev:(selected?.children?.[0]?.id||initialCategory||r[0]?.children?.[0]?.id||r[0]?.id||""));};
    if(cached){apply(cached.value);if(!cached.isStale)return()=>{live=false;};}
    void metadata.read<Category[]>(p,"catalog.getCategories",{},!!cached?.isStale).then(r=>{if(live)apply(r);}).catch(e=>{if(live&&!cached)setError(pluginError(e));});
    return()=>{live=false;};
  },[p.meta.id,p.revision,metadata,lockedCategoryId]);
  useEffect(()=>{let live=true;setValues({});setSort("");const c=tree.flatMap(c=>[c,...c.children||[]]).find(c=>c.id===category);setFilters(c?.filters||[]);setSorts(c?.sorts||[]);if(category&&p.methods.includes("catalog.getFilters"))void metadata<{filters?:Filter[];sorts?:FilterOption[]}>("call",{id:p.meta.id,method:"catalog.getFilters",args:{categoryId:category}}).then(r=>{if(live){setFilters(r.filters||[]);setSorts(r.sorts||[]);}}).catch(e=>{if(live)setError(pluginError(e));});return()=>{live=false;};},[category]);
  const allItems=list.page?.items||[];
  const trimmedQuery=filterQuery.trim();
  const filteredItems=trimmedQuery?allItems.filter(item=>matchesCategoryFilter(item,trimmedQuery)):allItems;
  return <>{!lockedCategoryId&&<div className="hpp-category-tree">{tree.map(c=><div key={c.id}><button aria-pressed={category===c.id} className={category===c.id?"selected":""} onClick={()=>setCategory(c.id)}>{c.label}</button>{c.children?.map(child=><button key={child.id} aria-pressed={category===child.id} className={category===child.id?"selected":""} onClick={()=>setCategory(child.id)}>{child.label}</button>)}</div>)}</div>}<FilterControls filters={filters} values={values} change={setValues}/>{!!sorts.length&&<label>排序 <select aria-label="分类排序" value={sort} onChange={e=>setSort(e.target.value)}><option value="">默认</option>{sorts.map(s=><option value={s.id} key={s.id}>{s.label}</option>)}</select></label>}<Notice error={error||list.error||list.warning}/>{trimmedQuery&&!list.busy&&<p className="text-[11px] text-mut mb-2">已从 {allItems.length} 部已加载内容中筛选出 {filteredItems.length} 部</p>}{list.busy&&!list.page?<SourceLoadingBar label={loadingLabel||p.meta.name}/>:filteredItems.length?<MediaCards pluginId={p.meta.id} items={filteredItems} open={i=>open(p.meta.id,i.id)}/>:trimmedQuery?<p className="hpp-muted">当前已加载内容中没有匹配「{trimmedQuery}」的结果{list.page?.next?"，可点击下方加载更多继续检索":""}</p>:<MediaCards pluginId={p.meta.id} items={[]} open={i=>open(p.meta.id,i.id)}/>}<PageLoadMore next={list.page?.next} busy={list.busy} error={list.error} more={list.more}/></>;
}
type SearchFailure = { message: string; cursor?: string };

export function PluginSearch({open,manage}:{open:OpenMedia;manage:()=>void}) {
  const {sources,prefs,setPrefs}=useHost(),request=usePluginRequests(),metadata=usePluginRequests(),suggestRequest=usePluginRequests(),[query,setQuery]=useState(""),[submitted,setSubmitted]=useState(""),[pages,setPages]=useState<Record<string,Page<MediaItem>>>({}),[errors,setErrors]=useState<Record<string,SearchFailure>>({}),[busy,setBusy]=useState<Record<string,boolean>>({}),[tab,setTab]=useState("all"),[choice,setChoice]=useState<SearchHit[]|null>(null),[suggest,setSuggest]=useState<string[]>([]),[trending,setTrending]=useState<Record<string,string[]>>({}),[filters,setFilters]=useState<Filter[]>([]),[values,setValues]=useState<Record<string,string[]>>({}),epoch=useRef(0);
  const locks=useRef(new Map<string,number>()), consumed=useRef(new Map<string,Set<string>>()), searchFilters=useRef<Record<string,string[]>>({});
  const [warnings,setWarnings]=useState<Record<string,string>>({});
  const [viewMode,setViewMode]=useState<"grid"|"detail">("grid");
  const [showScope,setShowScope]=useState(false),inputRef=useRef<HTMLInputElement>(null);
  const [history,setHistory]=useState<string[]>(()=>{try{const saved=JSON.parse(localStorage.getItem("hpp.searchHistory")||"[]");return Array.isArray(saved)?[...new Set<string>(saved.filter((v:unknown):v is string=>typeof v==="string"&&!!v.trim()))].slice(0,20):[];}catch{return [];}});
  useEffect(()=>{try{localStorage.setItem("hpp.searchHistory",JSON.stringify(history));}catch{/* Search remains usable if storage is unavailable. */}},[history]);
  useEffect(()=>{if(!/Android|iPhone|iPad/i.test(navigator.userAgent))inputRef.current?.focus();},[]);

  const available=sources.filter(p=>p.methods.includes("search.search")),chosen=prefs.searchMode==="all"?available:prefs.searchIds.flatMap(id=>available.find(p=>p.meta.id===id)||[]).slice(0,prefs.searchMode==="single"?1:undefined),ids=chosen.map(p=>p.meta.id+p.revision).join("|");
  useEffect(()=>{let live=true;setTrending({});for(const p of chosen)if(p.methods.includes("search.trending"))void metadata<string[]>("call",{id:p.meta.id,method:"search.trending",args:{}}).then(r=>{if(live)setTrending(old=>({...old,[p.meta.id]:r}));}).catch(()=>{});return()=>{live=false;};},[ids]);
  useEffect(()=>{let live=true;setFilters([]);setValues({});const p=prefs.searchMode==="single"?chosen[0]:undefined;if(p?.methods.includes("search.getFilters"))void metadata<Filter[]>("call",{id:p.meta.id,method:"search.getFilters",args:{}}).then(r=>{if(live)setFilters(r);}).catch(()=>{});return()=>{live=false;};},[ids,prefs.searchMode]);
  useEffect(()=>{let live=true;setSuggest([]);const p=prefs.searchMode==="single"?chosen[0]:undefined;const timer=window.setTimeout(()=>{if(query.trim()&&p?.methods.includes("search.suggest"))void suggestRequest<string[]>("call",{id:p.meta.id,method:"search.suggest",args:{query}}).then(r=>{if(live)setSuggest(r);}).catch(()=>{});},300);return()=>{live=false;clearTimeout(timer);suggestRequest.cancelAll();};},[query,ids,prefs.searchMode]);
  useEffect(()=>{request.cancelAll();epoch.current++;setPages({});setErrors({});setBusy({});setSubmitted("");setTab(prefs.searchMode==="all"?"all":chosen[0]?.meta.id||"");return()=>{epoch.current++;request.cancelAll();};},[ids,prefs.searchMode]);
  const aggregate = prefs.searchMode !== "single";
  const load=async(p:InstalledPlugin,q:string,n:number,cursor?:string)=>{
    if(n!==epoch.current||locks.current.get(p.meta.id)===n||cursor!==undefined&&consumed.current.get(p.meta.id)?.has(cursor))return;
    locks.current.set(p.meta.id,n);
    const clearFailure = (old: Record<string, SearchFailure>) => {
      if (!old[p.meta.id]) return old;
      const next = { ...old };
      delete next[p.meta.id];
      return next;
    };
    setBusy(old=>({...old,[p.meta.id]:true}));
    if (!aggregate) setErrors(clearFailure);
    try{
      const r=await request<Page<MediaItem>>("call",{id:p.meta.id,method:"search.search",args:{query:q,filters:searchFilters.current,cursor,limit:40}});
      if(n!==epoch.current)return;
      if (aggregate) setErrors(clearFailure);
      const seen=cursor===undefined?new Set<string>():consumed.current.get(p.meta.id)||new Set<string>();
      if(cursor!==undefined)seen.add(cursor);consumed.current.set(p.meta.id,seen);
      const repeated=!!r.next&&seen.has(r.next);
      setWarnings(old=>({...old,[p.meta.id]:repeated?"来源返回了重复分页游标，已停止继续加载。":""}));
      setPages(old=>{
        const previous=cursor===undefined?[]:old[p.meta.id]?.items||[],ids=new Set(previous.map(i=>i.id));
        return {...old,[p.meta.id]:{...r,next:repeated?null:r.next,items:[...previous,...r.items.filter(i=>{if(ids.has(i.id))return false;ids.add(i.id);return true;})]}};
      });
    } catch (e) {
      if (n !== epoch.current || (e !== null && typeof e === "object" && "code" in e && e.code === "CANCELLED")) return;
      const message = pluginError(e);
      setErrors(old => {
        const previous = old[p.meta.id];
        if (previous?.message === message && previous.cursor === cursor) return old;
        return { ...old, [p.meta.id]: { message, cursor } };
      });
    }
    finally{if(locks.current.get(p.meta.id)===n)locks.current.delete(p.meta.id);if(n===epoch.current)setBusy(old=>({...old,[p.meta.id]:false}));}
  };
  const search=(q=query)=>{q=q.trim();if(!q||!chosen.length)return;setQuery(q);setHistory(old=>[q,...old.filter(h=>h!==q)].slice(0,20));request.cancelAll();const n=++epoch.current;locks.current.clear();consumed.current.clear();searchFilters.current=values;setSubmitted(q);setPages({});setErrors({});setWarnings({});setBusy({});setChoice(null);setSuggest([]);for(const p of chosen)void load(p,q,n);};
  useEffect(()=>{if(submitted)search(submitted);},[JSON.stringify(values)]);
  const hits=chosen.flatMap(p=>(pages[p.meta.id]?.items||[]).map(item=>({pluginId:p.meta.id,item}))),groups=mergeSearch(hits);
  const visibleGroups=tab==="all"?groups:hits.filter(h=>h.pluginId===tab).map(h=>[h]);
  const activeSources=tab==="all"?chosen:chosen.filter(p=>p.meta.id===tab);
  const failedSources = aggregate ? chosen.filter(p => errors[p.meta.id]) : [];
  const visibleFailures = tab === "all" ? failedSources : failedSources.filter(p => p.meta.id === tab);
  const pageFailureCount = failedSources.reduce((total, p) => total + (errors[p.meta.id].cursor !== undefined ? 1 : 0), 0);
  const searchFailureCount = failedSources.length - pageFailureCount;
  const failureLabels = [];
  if (searchFailureCount) failureLabels.push(`${searchFailureCount} 个来源搜索失败`);
  if (pageFailureCount) failureLabels.push(`${pageFailureCount} 个来源加载下一页失败`);
  const loading=activeSources.some(p=>busy[p.meta.id]);
  const clear=()=>{request.cancelAll();suggestRequest.cancelAll();epoch.current++;setQuery("");setSubmitted("");setPages({});setErrors({});setWarnings({});setBusy({});setChoice(null);setSuggest([]);inputRef.current?.focus();};
  const openGroup=(group:SearchHit[])=>group.length>1?setChoice(group):open(group[0].pluginId,group[0].item.id);
  const toggleSearchSource=(id:string)=>{
    const currentIds=(prefs.searchMode==="all"?available:chosen).map(p=>p.meta.id);
    const nextIds=currentIds.includes(id)?currentIds.filter(x=>x!==id):[...currentIds,id];
    const ordered=available.map(p=>p.meta.id).filter(x=>nextIds.includes(x));
    setPrefs(ordered.length===available.length?{searchMode:"all",searchIds:ordered}:{searchMode:"multiple",searchIds:ordered});
  };
  return <div className={"refined-page refined-search legacy-search-page absolute inset-0 bg-bg flex flex-col"+(isMobile?" refined-mobile":"")}>
    <header className="refined-search-heading"><h1>聚合搜索</h1><span>{chosen.length} 个参与搜索的来源</span></header>
    <div className="refined-search-console shrink-0 px-4 pb-3 flex items-center gap-2.5" style={{paddingTop:"calc(var(--sat, 0px) + 12px)"}}>
      <form className="hpp-search legacy-search-form flex-1 flex items-center gap-2 h-11 rounded-(--r-ctl) bg-s3 px-3.5 focus-within:bg-s4 transition-colors" onSubmit={e=>{e.preventDefault();search();inputRef.current?.blur();}}>
        <button type="submit" aria-label="搜索" disabled={!query.trim()||!chosen.length} className="text-mut shrink-0 pressable"><ISearch size={17}/></button>
        <input ref={inputRef} aria-label="搜索所有插件" placeholder="搜索作品、作者、题材…" value={query} onChange={e=>setQuery(e.target.value)} className="flex-1 min-w-0 bg-transparent text-[13.5px] text-on placeholder-dim outline-none"/>
        {query&&<button type="button" aria-label="清除搜索" onClick={clear} className="w-5 h-5 rounded-full bg-s4 flex items-center justify-center text-mut pressable"><IClose size={11}/></button>}
        <button className="refined-search-submit" type="submit" disabled={!query.trim()||!chosen.length}>搜索片源</button>
      </form>
      <button type="button" aria-label="搜索来源与筛选" aria-expanded={showScope} onClick={()=>setShowScope(v=>!v)} className="w-11 h-11 shrink-0 rounded-(--r-sm) flex items-center justify-center bg-primary text-on-primary pressable elev-2"><ISettings size={19}/></button>
    </div>
    {isMobile&&<button className="search-scope-trigger" aria-expanded={showScope} onClick={()=>setShowScope(v=>!v)}><ISettings size={15}/><span>搜索范围</span><strong>{prefs.searchMode==="all"?"综合 · 全部 "+chosen.length+" 个来源":"已选 "+chosen.length+" 个来源"}</strong><IChevR size={14}/></button>}
    <div className="refined-search-scroll flex-1 min-h-0 scroll-y px-4 pb-6">
      <div className="sr-only" role="status" aria-atomic="true">{submitted && failureLabels.length ? `有 ${failureLabels.join("，")}` : ""}</div>
      <div className={`legacy-search-options refined-scope ${showScope?"is-open":""}`}><Scope kind="search" plugins={available}/><FilterControls filters={filters} values={values} change={setValues}/><button onClick={manage} className="text-primary text-xs pressable">管理插件</button></div>
      {!!suggest.length&&query!==submitted&&<div className="flex flex-wrap gap-2 mb-3" aria-label="搜索建议">{suggest.map(s=><button className="px-3 h-8 rounded-(--r-ctl) bg-s3 text-xs text-on pressable" key={s} onClick={()=>search(s)}>{s}</button>)}</div>}
      {!submitted?<div className="refined-search-idle"><div className="refined-search-recents">
        {!!history.length&&<section className="mt-1 a-rise" aria-label="搜索历史">
          <div className="flex items-center justify-between"><span className="text-[13px] font-bold text-on">搜索历史</span><button onClick={()=>setHistory([])} className="text-[11px] text-dim pressable">清空</button></div>
          <div className="flex flex-wrap gap-2 mt-2.5">{history.map(h=><button key={h} onClick={()=>search(h)} className="px-3.5 h-8 rounded-(--r-ctl) bg-s3 text-[12px] text-on/80 pressable">{h}</button>)}</div>
        </section>}
        {chosen.filter(p=>trending[p.meta.id]?.length).map(p=><section key={p.meta.id} className="mt-5 rounded-(--r-md) bg-s2 p-3.5 a-rise"><div className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 text-[13px] font-semibold text-on/90"><IFireF size={15} className="text-primary"/>热门搜索</span><span className="text-[11px] text-mut">{p.meta.name}</span></div><div className="flex flex-wrap gap-2 mt-3">{trending[p.meta.id].map(s=><button key={s} onClick={()=>search(s)} className="px-3 h-7 rounded-(--r-ctl) bg-s3 text-[12px] text-on/85 pressable">{s}</button>)}</div></section>)}
        </div><aside className="refined-search-sources"><div className="refined-section-heading"><h2>参与搜索的来源（{chosen.length}/{available.length}）</h2><div className="refined-section-actions">{chosen.length<available.length&&<button type="button" onClick={()=>setPrefs({searchMode:"all",searchIds:available.map(p=>p.meta.id)})}>全部开启</button>}<button type="button" onClick={manage}>管理插件<IChevR size={14}/></button></div></div><div className="refined-source-list">{available.map(p=>{const active=chosen.some(c=>c.meta.id===p.meta.id);return <button type="button" role="switch" aria-checked={active} className={"refined-source-row"+(active?" is-active":"")} key={p.meta.id} onClick={()=>toggleSearchSource(p.meta.id)}><span className="refined-glyph">{p.meta.name.slice(0,1)}</span><span className="refined-source-meta"><strong>{p.meta.name}</strong><small>v{p.meta.version}</small></span><span className={"refined-source-switch"+(active?" is-on":"")} aria-hidden="true"><i/></span></button>;})}</div>
        {!available.length?<EmptySources manage={manage}/>:<p className="text-[11.5px] text-dim leading-relaxed mt-6">{chosen.length?"输入关键词后按回车搜索，也可以点搜索历史或热门词直接查看。":"请在右上角选择搜索片源。"}</p>}
      </aside></div>:<>
        {chosen.length>1&&<nav className="legacy-search-tabs flex gap-2 overflow-x-auto pb-2" aria-label="搜索结果来源"><button aria-pressed={tab==="all"} className={tab==="all"?"selected":""} onClick={()=>{setTab("all");setChoice(null);}}>全部</button>{chosen.map(p=><button key={p.meta.id} aria-pressed={tab===p.meta.id} className={tab===p.meta.id?"selected":""} onClick={()=>{setTab(p.meta.id);setChoice(null);}}>{p.meta.name}{busy[p.meta.id]?" · 加载中":` · ${pages[p.meta.id]?.items.length||0}`}</button>)}</nav>}
        <div className="refined-results-toolbar"><div className="text-[11.5px] text-mut mt-1 mb-2.5" aria-live="polite">「{submitted}」共 <span className="text-primary font-bold">{visibleGroups.length}</span> 条结果{loading?" · 搜索中…":""}</div><div className="refined-view-toggle" aria-label="结果显示方式"><button aria-pressed={viewMode==="grid"} onClick={()=>setViewMode("grid")}>海报网格</button><button aria-pressed={viewMode==="detail"} onClick={()=>setViewMode("detail")}>详细卡片</button></div></div>
        {!!failureLabels.length && <details className="mb-3 rounded-(--r-md) bg-s2 text-xs">
          <summary className="cursor-pointer rounded-(--r-md) px-3 py-2.5 text-mut focus-visible:outline-2 focus-visible:outline-primary">{failureLabels.join(" · ")}</summary>
          {!!visibleFailures.length && <ul className="px-3 pb-2">
            {visibleFailures.map(p => {
              const failure = errors[p.meta.id];
              return <li key={p.meta.id} className="flex items-center justify-between gap-3 border-t border-(--surface-border) py-1">
                <div className="min-w-0 wrap-break-word"><strong className="font-medium">{p.meta.name}</strong><p className="text-mut">{failure.cursor === undefined ? "搜索失败" : "加载下一页失败"}：<span>{failure.message}</span></p></div>
                <button className="pressable min-h-9 shrink-0 px-2 text-primary disabled:opacity-50" aria-label={`重试 ${p.meta.name}`} disabled={busy[p.meta.id]} onClick={() => void load(p, submitted, epoch.current, failure.cursor)}>{busy[p.meta.id] ? "重试中…" : "重试"}</button>
              </li>;
            })}
          </ul>}
          {visibleFailures.length < failedSources.length && <p className="px-3 pb-3 text-mut">切换到「全部」查看其他失败来源。</p>}
        </details>}
        {choice?<div className="hpp-source-choice legacy-search-options"><div className="flex items-center justify-between mb-3"><h2 className="text-sm font-bold">选择内容来源</h2><button onClick={()=>setChoice(null)} className="text-primary text-xs">返回搜索</button></div>{choice.map(h=><button className="block w-full text-left p-3 mb-2 bg-s3 rounded-(--r-ctl) text-xs" key={h.pluginId+h.item.id} onClick={()=>open(h.pluginId,h.item.id)}>{sources.find(p=>p.meta.id===h.pluginId)?.meta.name} · {h.item.title}</button>)}</div>:
          <SearchPosters viewMode={viewMode} groups={visibleGroups} names={Object.fromEntries(sources.map(p=>[p.meta.id,p.meta.name]))} open={openGroup}/>}
        {!visibleGroups.length&&(loading?<div className="flex justify-center py-12"><div className="w-8 h-8 spinner" aria-label="正在搜索"/></div>:<div className="py-12 text-center text-mut"><ISearch size={26} className="mx-auto mb-3"/><p className="text-sm">没有找到相关内容</p><p className="text-xs text-dim mt-2">换个关键词或片源试试</p></div>)}
        {activeSources.map(p => {
          const failure = errors[p.meta.id];
          return <section key={p.meta.id}><Notice error={(!aggregate&&failure?.message)||warnings[p.meta.id]||""}/>{!aggregate&&failure&&<button className="text-primary text-xs py-3" onClick={()=>void load(p,submitted,epoch.current,failure.cursor)}>重试搜索</button>}{pages[p.meta.id]?.next&&<PageLoadMore next={pages[p.meta.id].next} busy={!!busy[p.meta.id]} error={failure?.message||""} more={()=>void load(p,submitted,epoch.current,pages[p.meta.id].next||undefined)} label={`加载更多 · ${p.meta.name}`}/>}</section>;
        })}
      </>}
    </div>
  </div>;
}
