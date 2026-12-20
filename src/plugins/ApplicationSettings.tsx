import ProxySettings from "./ProxySettings";
import yellowfruitConf from "./yellowfruit.conf?raw";
import { playbackSources, SourcePicker } from "./ImmersiveHome";
import { IBack, IChevR, IGrid, ISettings, IMoon, ISun, IVolMute, IPlayF, IRefresh, ILockF, IInfo, ILink, IPhone } from "../icons";
import type { ReactNode } from "react";
import { Toggle } from "../components/ui";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { checkAppUpdate, type AppRelease } from "../appUpdates";
import { useStore, type Tab } from "../store";
import { APP_VERSION, isMobile } from "../environment";
import { useHost } from "./HostContext";
import { BrowseFrame, Notice } from "./BrowsePages";
import { pluginCommand, pluginError } from "./client";
import { usePluginRequests } from "./usePluginRequests";
import type { UpdatePolicy } from "./updateClient";
export default function ApplicationSettings({ onBack }: { onBack: () => void }) {
  const app = useStore(), host = useHost(), [error, setError] = useState("");
  const [picker, setPicker] = useState(false);
  const available = playbackSources(host.sources), selected = available.filter(p => host.prefs.homeIds.includes(p.meta.id));
  const request = usePluginRequests(), [clearing, setClearing] = useState(false);
  const updatePolicy = async (changes: Partial<UpdatePolicy>) => {
    setClearing(true); setError("");
    try { await request("updates.policy.set", { ...host.updates.policy, ...changes }); await host.refreshUpdates(); }
    catch (e) { setError(pluginError(e)); } finally { setClearing(false); }
  };
  return <div className={"absolute inset-0 bg-bg flex flex-col legacy-settings refined-page"+(isMobile?" refined-mobile":"")}>
    <div className="shrink-0 bg-s1">
      <div aria-hidden="true"/>
      <div style={{display:"flex",alignItems:"center",gap:8,paddingTop:"calc(var(--sat, 0px) + 8px)",paddingBottom:10,paddingLeft:12,paddingRight:16}}>
        <button onClick={onBack} aria-label="返回" className="w-9 h-9 rounded-full flex items-center justify-center text-on hover:bg-s3 shrink-0 pressable" style={{marginRight:0}}><IBack size={20}/></button>
        <span className="w-7 h-7 rounded-(--r-sm) bg-pc text-on-pc flex items-center justify-center shrink-0"><ISettings size={15}/></span>
        <h1 className="text-[17px] font-semibold tracking-wide text-on leading-none" style={{fontSize:17}}>设置</h1>
      </div>
    </div>
    <div className="flex-1 min-h-0 scroll-y px-4 pt-1 pb-10"><div className="refined-settings-grid"><Notice error={error||app.error}/><div className="refined-settings-column">
      <Section title="外观"><Setting icon={app.theme==="dark"?<IMoon size={16}/>:<ISun size={16}/>} title="外观" description="切换应用的深色与浅色外观"><select className="settings-select" aria-label="外观" value={app.themePref} onChange={e=>app.setTheme(e.target.value as "dark"|"light"|"system")}><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></Setting>
        <Setting icon={<IGrid size={16}/>} title="每行卡片数" description={isMobile?"自动时按当前屏幕宽度自适应（手机竖屏约 3 个）":"自动时按窗口宽度自适应"}><select className="settings-select" aria-label="每行卡片数" value={app.cardColumns} onChange={e=>app.setCardColumns(Number(e.target.value))}><option value={0}>自动</option>{[3,4,5,6,7,8,9,10,11,12].map(n=><option value={n} key={n}>{n}</option>)}</select></Setting>
        <Setting icon={<IGrid size={16}/>} title="启动后打开"><select className="settings-select" aria-label="启动后打开" value={app.startPage} onChange={e=>app.setStartPage(e.target.value as Tab)}><option value="home">首页</option><option value="search">搜索</option><option value="category">分类</option><option value="profile">我的</option></select></Setting>
        {isMobile&&<Setting icon={<IPhone size={16}/>} title="底部导航显示图标" description="关闭时仅显示文字"><Toggle label="底部导航显示图标" on={app.tabIcons} onChange={app.setTabIcons}/></Setting>}
      </Section>
      <Section title="播放">
        <Setting icon={<IPlayF size={16}/>} title="首页自动播放"><Toggle label="首页自动播放" on={host.prefs.homeAutoPlay} onChange={homeAutoPlay=>host.setPrefs({homeAutoPlay})}/></Setting>
        <button className="w-full text-left" onClick={()=>setPicker(true)} aria-haspopup="dialog"><Setting icon={<IGrid size={16}/>} title="首页播放片源" description={host.prefs.homeMode==="all"?`全部片源 · ${available.length} 个`:host.prefs.homeMode==="single"?selected[0]?.meta.name||"尚未选择片源":`已选择 ${selected.length} 个片源`}><IChevR size={15}/></Setting></button>
        <Setting icon={<IVolMute size={16}/>} title="启动时静音" description="每次启动默认静音，下次启动生效"><Toggle label="启动时静音" on={app.muteOnStartup} onChange={app.setMuteOnStartup}/></Setting>
        <Setting icon={<IPlayF size={16}/>} title="自动播放下一条" description="播完后继续下一集或下一部作品"><Toggle label="自动播放下一条" on={host.prefs.autoNext} onChange={autoNext=>host.setPrefs({autoNext})}/></Setting>
        <Setting icon={<IRefresh size={16}/>} title="播放失败后尝试其他播放流" description="尝试当前来源可用的其他播放流"><Toggle label="播放失败后尝试其他播放流" on={host.prefs.playbackFallback} onChange={playbackFallback=>host.setPrefs({playbackFallback})}/></Setting>
      </Section>
      <Section title="插件与内容">
        <Setting icon={<IRefresh size={16}/>} title="启动时自动检查插件更新" description="同一地址的自动检查至少间隔 24 小时"><Toggle label="启动时自动检查插件更新" on={host.updates.policy.checkOnStartup} disabled={clearing} onChange={checkOnStartup=>void updatePolicy({checkOnStartup})}/></Setting>
        <Setting icon={<IGrid size={16}/>} title="自动安装插件更新" description="在当前播放结束后安装更高版本"><Toggle label="自动安装插件更新" on={host.updates.policy.autoInstall} disabled={clearing} onChange={autoInstall=>void updatePolicy({autoInstall})}/></Setting>
        <Setting icon={<ILockF size={16}/>} title="内容范围"><select className="settings-select" aria-label="内容范围" value={host.prefs.mature ? "complete" : "standard"} onChange={event=>host.setPrefs({mature:event.target.value === "complete"})}><option value="standard">标准</option><option value="complete">完整</option></select></Setting>
      </Section>
      </div><div className="refined-settings-column">
      <Section title="网络"><ProxySettings/><ProxyConfSetting/><Setting icon={<ILockF size={16}/>} title="严格安全模式" description="用于插件与媒体请求。自建服务需要访问局域网时可关闭。"><Toggle label="严格安全模式" on={app.strictSecurity} disabled={!app.strictSecurityReady||app.securityPending} onChange={on=>void app.setStrictSecurity(on).catch(e=>setError(pluginError(e)))}/></Setting></Section>
      <Section title="关于"><Setting icon={<IInfo size={16}/>} title={`YellowFruit ${APP_VERSION}`} description="由用户自行导入内容源与解析器的插件视频播放器"/><AppUpdateSetting/></Section>
    </div></div></div>
    {picker&&<SourcePicker plugins={available} close={()=>setPicker(false)} manage={()=>app.push({kind:"plugins"})}/>}
  </div>;
}

function ProxyConfSetting() {
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState("");
  const downloadConf = async () => {
    setStatus("");
    try {
      const { url } = await pluginCommand<{ url: string }>("proxy.conf.url");
      await invoke("open_external_media", { url });
      setStatus("已交由系统浏览器下载 yellowfruit.conf，下载后可直接导入 Shadowrocket");
      return;
    } catch {
      /* fallback to browser download below */
    }
    try {
      const blob = new Blob([yellowfruitConf], { type: "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "yellowfruit.conf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus("已触发下载 yellowfruit.conf");
    } catch {
      setStatus("下载受限，请点右侧「复制」后粘贴保存");
    }
  };
  const copyConf = async () => {
    try {
      await navigator.clipboard.writeText(yellowfruitConf);
      setCopied(true);
      setStatus("已复制到剪贴板，可在 Shadowrocket 中新建配置粘贴");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatus("复制失败，请检查剪贴板权限");
    }
  };
  return <div>
    <Setting icon={<ILink size={16}/>} title="分流规则设置" description="yellowfruit.conf · Shadowrocket 分流">
      <div className="flex items-center gap-1.5">
        <button type="button" onClick={() => void downloadConf()} className="px-2.5 py-1.5 rounded-lg bg-primary text-on-primary text-[11.5px] font-medium pressable">下载</button>
        <button type="button" onClick={() => void copyConf()} className="px-2.5 py-1.5 rounded-lg bg-s3 text-on text-[11.5px] pressable">{copied ? "已复制" : "复制"}</button>
      </div>
    </Setting>
    {status && <p className="text-[11px] text-primary pb-2.5 pl-14 pr-3.5">{status}</p>}
  </div>;
}

function AppUpdateSetting() {
  const [checking, setChecking] = useState(false), [opening, setOpening] = useState(false);
  const [message, setMessage] = useState("手动检查 GitHub 正式 Release"), [error, setError] = useState("");
  const [release, setRelease] = useState<AppRelease | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { active.current?.abort(); active.current = null; }, []);
  const check = async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setChecking(true); setError(""); setRelease(null); setMessage("正在检查更新…");
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    try {
      const result = await checkAppUpdate(APP_VERSION, controller.signal);
      if (active.current !== controller) return;
      setRelease(result);
      setMessage(result ? result.available ? `发现新版本 ${result.tag}` : `暂无更新 · 最新发布 ${result.tag}` : "暂无正式发布版本");
    } catch (e) {
      if (active.current !== controller) return;
      setMessage("检查未完成");
      setError(controller.signal.aborted ? "检查超时，请重试" : e instanceof Error ? e.message : "检查更新失败，请重试");
    } finally {
      window.clearTimeout(timeout);
      if (active.current === controller) { active.current = null; setChecking(false); }
    }
  };
  const open = async () => {
    if (!release || opening) return;
    setOpening(true); setError("");
    try { await invoke<void>("open_url", { url: release.url }); }
    catch { setError("无法打开浏览器，请重试"); }
    finally { setOpening(false); }
  };
  return <div>
    <Setting icon={<IRefresh size={16}/>} title="检查更新" description={<span role="status">{message}</span>}>
      <div className="flex flex-col items-end gap-2 text-[12px] text-primary">
        {release?.available && <button className="pressable disabled:opacity-50" disabled={opening || checking} onClick={() => void open()}>{opening ? "正在打开…" : "前往 Release"}</button>}
        <button className="pressable disabled:opacity-50" disabled={checking || opening} onClick={() => void check()}>{checking ? "检查中…" : release ? "重新检查" : "检查更新"}</button>
      </div>
    </Setting>
    {error && <div className="px-3.5 pb-3"><Notice error={error}/></div>}
  </div>;
}

// Reused Settings row/section structure from 5f88442.
function Section({title,children}:{title:string;children:ReactNode}) {return <div className="refined-settings-group"><h2 className="text-[10.5px] font-semibold text-dim tracking-wide px-1 mt-4 mb-1.5">{title}</h2><section className="rounded-(--r-md) bg-s2 divide-y divide-s3">{children}</section></div>;}
function Setting({icon,title,description,children}:{icon:ReactNode;title:string;description?:ReactNode;children?:ReactNode}) {return <div className="flex items-center gap-3 px-3.5 py-3"><span className="shrink-0 w-8 h-8 rounded-full bg-s3 flex items-center justify-center text-primary">{icon}</span><div className="flex-1 min-w-0"><div className="text-[12.5px] text-on">{title}</div>{description&&<div className="text-[10.5px] text-mut">{description}</div>}</div><div className="shrink-0 flex">{children}</div></div>;}
