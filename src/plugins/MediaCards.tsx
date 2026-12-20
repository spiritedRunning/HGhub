import { WatchBadge, useObserveWatchCounts, useWorkWatchStatus } from "./WatchBadge";
import type { WatchStatus } from "./watchStatus";
import { IPlayF } from "../icons";
import { useEffect, useState } from "react";
import type { ImageRef, MediaItem } from "./protocol";
import { pluginCommand, releaseMedia } from "./client";

const assetCache = new Map<string, string>();
const sessionOrder: string[] = [];
const sessionKeys = new Map<string, string[]>();
const MAX_ASSET_SESSIONS = 600;
const ASSET_CACHE_LIMIT = 12000;

function assetKey(pluginId: string, asset: ImageRef) {
  return pluginId + "\0" + JSON.stringify(asset);
}

function evictSession(sessionId: string) {
  const keys = sessionKeys.get(sessionId);
  if (keys) {
    for (const k of keys) assetCache.delete(k);
    sessionKeys.delete(sessionId);
  }
  releaseMedia(sessionId);
}

function markAssetVerified(pluginId: string, asset: ImageRef, url: string) {
  if (!url) return;
  const k = assetKey(pluginId, asset);
  assetCache.delete(k);
  assetCache.set(k, url);
  while (assetCache.size > ASSET_CACHE_LIMIT) assetCache.delete(assetCache.keys().next().value!);
}

function registerSession(sessionId: string, keys: string[]) {
  sessionOrder.push(sessionId);
  sessionKeys.set(sessionId, keys);
  while (sessionOrder.length > MAX_ASSET_SESSIONS) {
    const oldest = sessionOrder.shift();
    if (oldest) evictSession(oldest);
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("hpp.changed", () => {
    while (sessionOrder.length) {
      const id = sessionOrder.shift();
      if (id) releaseMedia(id);
    }
    sessionKeys.clear();
    assetCache.clear();
  });
}

export function useAssetUrls(pluginId: string, assets: ImageRef[]) {
  const encoded = JSON.stringify(assets);
  const [urls, setUrls] = useState<string[]>(() => assets.map(a => assetCache.get(assetKey(pluginId, a)) || ""));
  const [retryTick, setRetryTick] = useState(0);
  useEffect(() => {
    const onRetry = (event: Event) => {
      const targetId = (event as CustomEvent<{ pluginId?: string }>).detail?.pluginId;
      if (targetId && targetId !== pluginId) return;
      if (assets.some(a => !assetCache.get(assetKey(pluginId, a)))) {
        setRetryTick(v => v + 1);
      }
    };
    window.addEventListener("hpp.retryBroken", onRetry);
    return () => window.removeEventListener("hpp.retryBroken", onRetry);
  }, [pluginId, encoded]);
  useEffect(() => {
    let disposed = false;
    const cached = assets.map(a => assetCache.get(assetKey(pluginId, a)) || "");
    setUrls(prev => (prev.length === cached.length && prev.every((v, i) => v === cached[i]) ? prev : cached));
    const missingIndices: number[] = [];
    for (let i = 0; i < assets.length; i++) {
      if (!cached[i]) missingIndices.push(i);
    }
    if (missingIndices.length) void (async () => {
      const next = [...cached];
      for (let start = 0; start < missingIndices.length; start += 200) {
        const batchIdx = missingIndices.slice(start, start + 200);
        const batchAssets = batchIdx.map(i => assets[i]);
        let r: { sessionId: string; urls: string[] };
        try {
          r = await pluginCommand<{ sessionId: string; urls: string[] }>("assets.prepare", { id: pluginId, assets: batchAssets });
        } catch (e) {
          if ((e as { code?: string })?.code === "RATE_LIMITED" && sessionOrder.length) {
            const drop = Math.max(1, Math.ceil(sessionOrder.length / 2));
            for (let k = 0; k < drop; k++) {
              const old = sessionOrder.shift();
              if (old) evictSession(old);
            }
            r = await pluginCommand<{ sessionId: string; urls: string[] }>("assets.prepare", { id: pluginId, assets: batchAssets });
          } else {
            throw e;
          }
        }
        if (disposed) {
          releaseMedia(r.sessionId);
          return;
        }
        const registeredKeys: string[] = [];
        for (let j = 0; j < batchIdx.length; j++) {
          const url = r.urls[j] || "";
          const k = assetKey(pluginId, batchAssets[j]);
          if (url) {
            registeredKeys.push(k);
          }
          next[batchIdx[j]] = url;
        }
        registerSession(r.sessionId, registeredKeys);
      }
      if (!disposed) setUrls(next);
    })().catch(() => {});
    return () => { disposed = true; };
  }, [pluginId, encoded, retryTick]);
  return urls;
}

export default function MediaCards({ pluginId, items, open, landscape=false }: {pluginId:string;items:MediaItem[];open:(item:MediaItem)=>void;landscape?:boolean}) {
  const watchStatus = useWorkWatchStatus();
  useObserveWatchCounts(items.map(item => ({ pluginId, item })));
  const assets=items.flatMap(i=>(landscape?i.backdrop||i.cover:i.cover)?[landscape?i.backdrop||i.cover!:i.cover!]:[]);
  const urls=useAssetUrls(pluginId,assets);let n=0;
  const [broken,setBroken]=useState<Record<string,boolean>>({});
  useEffect(()=>{setBroken({});},[pluginId,urls]);
  useEffect(()=>{
    const onRetry=(event:Event)=>{
      const targetId=(event as CustomEvent<{pluginId?:string}>).detail?.pluginId;
      if(!targetId||targetId===pluginId)setBroken({});
    };
    window.addEventListener("hpp.retryBroken",onRetry);
    return ()=>window.removeEventListener("hpp.retryBroken",onRetry);
  },[pluginId]);
  return <div className={`hpp-cards ${landscape?"hpp-landscape":""}`}>{items.map((item,index)=>{
    const rawCover = landscape ? item.backdrop || item.cover : item.cover;
    const url=rawCover?urls[n++]:undefined;
    const cover=url&&!broken[url]?url:undefined;
    return <button className="hpp-media-card" key={`${item.id}-${index}`} onClick={()=>open(item)}><div className="hpp-poster">{cover?<img src={cover} alt="" decoding="async" onLoad={()=>{if(rawCover&&url)markAssetVerified(pluginId,rawCover,url);}} onError={()=>{if(rawCover)assetCache.delete(assetKey(pluginId,rawCover));setBroken(b=>({...b,[url!]:true}));}}/>:(!rawCover||broken[url||""])?<span>{[...item.title].slice(0,2).join("")}</span>:null}{item.badge&&<small>{item.badge}</small>}<WatchBadge status={watchStatus(pluginId, item)}/></div><strong>{item.title}</strong><p>{[item.year,item.type,item.episodeCount?`${item.episodeCount} 集`:null].filter(Boolean).join(" · ")}</p></button>;
  })}</div>;
}

export function RowCard({ v, onOpen, cover, status, failed, onCoverLoad, onCoverError }: { v: MediaItem; onOpen: () => void; cover?: string; status?: WatchStatus; failed?: boolean; onCoverLoad?: () => void; onCoverError?: () => void }) {
  return (
    <button onClick={onOpen} className="legacy-row-card w-[104px] shrink-0 text-left snap-start pressable group">
      <div className="relative w-full rounded-(--r-sm) overflow-hidden bg-s1 elev-1" style={{ paddingTop: "133%" }}>
        {cover ? <img src={cover} alt="" loading="lazy" decoding="async" onLoad={onCoverLoad} onError={onCoverError} className="absolute inset-0 w-full h-full object-cover"/> : (!v.cover || failed) ? <span className="absolute inset-0 grid place-items-center text-mut">{[...v.title].slice(0,2).join("")}</span> : null}
        <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/75 to-transparent" />
        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md text-[8.5px] font-bold brand-grad">
          {v.badge || (v.status === "finished" ? "完结" : v.episodeCount ? `${v.episodeCount}集` : v.type || "")}
        </span>
        <WatchBadge status={status}/>
        <span className="absolute bottom-1.5 right-1.5 flex items-center gap-0.5 text-[9px] font-semibold text-white/90 tsh"><IPlayF size={9} />{v.stats?.plays ?? ""}</span>
      </div>
      <div className="mt-1.5 text-[11.5px] font-medium text-on clamp-1 leading-tight">{v.title}</div>
      <div className="text-[10px] text-mut clamp-1 mt-0.5">{v.tags?.slice(0, 2).join(" · ")}</div>
    </button>
  );
}

export function MediaRow({pluginId,items,open}:{pluginId:string;items:MediaItem[];open:(item:MediaItem)=>void}) {
  const urls=useAssetUrls(pluginId,items.flatMap(i=>i.cover?[i.cover]:[]));
  const watchStatus=useWorkWatchStatus();
  useObserveWatchCounts(items.map(item=>({pluginId,item})));
  const [broken,setBroken]=useState<Record<string,boolean>>({});
  useEffect(()=>{setBroken({});},[pluginId,urls]);
  useEffect(()=>{const onRetry=(event:Event)=>{const targetId=(event as CustomEvent<{pluginId?:string}>).detail?.pluginId;if(!targetId||targetId===pluginId)setBroken({});};window.addEventListener("hpp.retryBroken",onRetry);return ()=>window.removeEventListener("hpp.retryBroken",onRetry);},[pluginId]);
  let index=0;
  return <>{items.map(item=>{const url=item.cover?urls[index++]:undefined;const isBroken=!!(url&&broken[url]);const cover=url&&!isBroken?url:undefined;return <RowCard key={item.id} v={item} status={watchStatus(pluginId, item)} cover={cover} failed={isBroken} onCoverLoad={()=>{if(item.cover&&url)markAssetVerified(pluginId,item.cover,url);}} onCoverError={()=>{if(item.cover)assetCache.delete(assetKey(pluginId,item.cover));if(url)setBroken(b=>({...b,[url]:true}));}} onOpen={()=>open(item)}/>;})}</>;
}
