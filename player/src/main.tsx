import React, {useEffect, useRef, useState} from "react";
import {createRoot} from "react-dom/client";
import QRCode from "qrcode";

import {Recent,recents,recentByHash,removeRecent,original,saveRecent} from "./history";
import {StartupSpeed,SpeedEstimate} from "./startup-speed";
import {Icon,IconName,pretty} from "./controls";
declare const webapis:any, tizen:any;
type FileInfo = {id:number, path:string, length:number};
type Entry = {duration_ms?:number,requesting?:boolean,hash:string,title?:string,name?:string,media_title?:string, file_stats?:FileInfo[], stat:number, active_peers?:number, download_speed?:number,
  discovery_retries?:number, pending_peers?:number, tracker_results?:Record<string,string>, dht_nodes?:number, buffer_end?:number,reader_ahead?:number, reader_sequence?:number, head_done?:number, head_goal?:number, tail_done?:number, tail_goal?:number, bytes_read_data?:number};
type Track = {index:number, type:"AUDIO"|"TEXT", extra_info:string};
type Phase = "preload"|"prepare"|"buffer"|"playing";
const av = webapis.avplay;
const movie = /\.(mp4|mkv|mov|m4v|webm|ts|m2ts|avi|mpg|mpeg)$/i;
const sleep = (ms:number) => new Promise(r=>setTimeout(r,ms));
const mib = (n=0)=>(n/1048576).toFixed(1);
function clock(ms:number){
  const sec=Math.floor(Math.max(0,ms)/1000);
  return [Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map((v,i)=>i?String(v).padStart(2,"0"):v).join(":");
}
let api="";
async function json(path:string,body?:object,signal?:AbortSignal){
  const response=await fetch(api+path,{method:body?"POST":"GET",body:body?JSON.stringify(body):undefined,
    headers:body?{"Content-Type":"application/json"}:undefined,signal:signal||AbortSignal.timeout(8000),cache:"no-store"});
  if(!response.ok)throw Error((await response.text()).slice(0,200)||"HTTP "+response.status);
  return response.json();
}
function details(t:Track){try{return JSON.parse(t.extra_info||"{}");}catch{return {};}}
function trackLabel(t:Track){
  const v=details(t);
  return [v.language||v.track_lang||v.subtitle_lang,v.codec_fourcc||v.codec_name||v.fourCC?.split("/").pop(),v.channels?String(v.channels)+" кан.":null,"№ "+t.index].filter(Boolean).join(" · ");
}
const scanMessage="Отсканируйте код телефоном в той же сети";

function Brand(){
  return <header className="pair-brand"><img src="icon.png" alt=""/>Torrent Player</header>;
}

function fileSize(bytes:number){
  const gib=bytes>=1073741824;
  return (bytes/(gib?1073741824:1048576)).toLocaleString("ru-RU",{maximumFractionDigits:1})+(gib?" ГиБ":" МиБ");
}

function Files({files,play}:{files:FileInfo[],play:(f:FileInfo)=>void}){
  return <div className="files" aria-label="Видеофайлы">{files.map(f=>{
    const slash=f.path.lastIndexOf("/"), name=f.path.slice(slash+1);
    return <button className="file-row" key={f.id} onClick={()=>play(f)}>
      <span className="file-copy"><span className="file-name" title={name}>{pretty(name)}</span>
        {slash>0 && <small className="file-dir">{f.path.slice(0,slash)}</small>}</span>
      <span className="file-size">{fileSize(f.length)}</span><span className="file-arrow" aria-hidden="true">›</span>
    </button>;
  })}</div>;
}

function Loading({titleText,phase,info,percent,network,activity,assessment}:{titleText:string,phase:Phase,info:Entry|null,percent:number|null,network:string,activity:string,assessment:React.ReactNode}){
  const preload=phase==="preload", native=phase==="buffer";
  const head=info?.head_goal||0, tail=info?.tail_goal||0;
  const done=(info?.head_done||0)+(info?.tail_done||0);
  const value=preload?(info?.stat===2 && head+tail>0?Math.floor(100*done/(head+tail)):null):percent;
  const amount=value===null?null:Math.min(100,Math.max(0,value));
  const title=preload?"Подготовка фильма":native?"Пополняем буфер":"Заполняем буфер";
  const progress=<div className="load-meter"><div className="load-track" role="progressbar" aria-label={title}
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={amount??undefined}>
    {amount!==null && <i style={{width:amount+"%"}}/>}</div>
    <span className="load-number">{amount===null?"…":amount+"%"}</span></div>;
  if(native)return <aside className="buffer rebuffer"><strong>{title}</strong>{progress}<small>{network} · {activity}</small></aside>;
  return <section className="screen loading buffer"><Brand/><div className="load-body">
    <h1>{title}</h1><p className="load-file">{titleText}</p>{progress}
    {preload && info?.stat===2 && head>0 && <div className="load-details">
      <span>Начало файла <b>{mib(info.head_done)} / {mib(head)} МиБ</b></span>
      {tail>0 && <span>Индекс <b>{mib(info.tail_done)} / {mib(tail)} МиБ</b></span>}
    </div>}{assessment}</div><footer className="screen-foot"><span>{network}</span><span>{activity}</span></footer></section>;
}

function RecentList({items,open,remove}:{items:Recent[],open:(r:Recent)=>void,remove:(hash:string)=>Promise<void>}){
  const list=useRef<HTMLDivElement>(null), nextFocus=useRef<number|null>(null);
  const [activeHash,setActiveHash]=useState(items[0].hash);
  const activeIndex=Math.max(0,items.findIndex(r=>r.hash===activeHash));
  React.useLayoutEffect(()=>{
    if(nextFocus.current===null)return;
    const card=list.current?.children[Math.min(nextFocus.current,items.length-1)];
    card?.querySelector<HTMLButtonElement>(".recent-open")?.focus();
    nextFocus.current=null;
  },[items]);
  function navigate(e:React.KeyboardEvent<HTMLDivElement>){
    if(e.keyCode===13 && e.repeat){e.preventDefault();return;}
    const code=e.keyCode;
    if(code<37||code>40)return;
    const button=e.target as HTMLButtonElement,card=button.closest(".recent-card");
    if(!card)return;
    e.preventDefault();e.stopPropagation();
    const cards=Array.from(list.current!.children);
    let index=cards.indexOf(card);
    if(code===37)index=Math.max(0,index-1);
    if(code===39)index=Math.min(cards.length-1,index+1);
    const cross=code===38 || (code!==40 && button.classList.contains("recent-remove"));
    cards[index].querySelector<HTMLButtonElement>(cross?".recent-remove":".recent-open")?.focus();
  }
  return <section className="recent"><header><h2>Недавние торренты</h2>
    {items.length>1&&<span>{activeIndex+1} / {items.length}</span>}</header>
    <div ref={list} className="recent-list" onKeyDown={navigate}>{items.map((r,index)=>
      <div className="recent-card" key={r.hash} onFocus={e=>{
        setActiveHash(r.hash);e.currentTarget.scrollIntoView({block:"nearest",inline:"nearest"});
      }}>
        <button className="recent-open" onClick={()=>open(r)}><span title={r.title}>{r.title}</span>
          <small>{r.position>=1000?"Продолжить с "+clock(r.position):"Смотреть сначала"}</small>
          {r.duration>0&&<i style={{width:Math.min(100,100*r.position/r.duration)+"%"}}/>}</button>
        <button className="recent-remove" aria-label={"Убрать из недавних: "+r.title} title="Убрать из недавних"
          onClick={async()=>{nextFocus.current=index;try{await remove(r.hash);}catch{nextFocus.current=null;}}}>×</button>
      </div>)}</div></section>;
}
function PairScreen({url,qr,message,items,open,remove}:{url:string,qr:string,message:string,items:Recent[],open:(r:Recent)=>void,remove:(hash:string)=>Promise<void>}){
  return <main className={"screen pair-screen"+(items.length?" has-history":"")}>
    <Brand/>
    <section className="pair">
      <div className="pair-copy">
        <h1>Отправить фильм<br/><em>на телевизор</em></h1>
        <p className="status">{message===scanMessage?"Отсканируйте QR-код телефоном в той же Wi-Fi сети.":message}</p>
        <p>Выберите файл <strong>.torrent</strong> или вставьте <strong>magnet-ссылку</strong>.</p>
      </div>
      <div className="pair-code"><img width="492" height="492" src={qr} alt="QR-код для отправки фильма на телевизор"/></div>
    </section>
    {items.length>0&&<RecentList items={items} open={open} remove={remove}/>}
    <footer className="pair-address"><span>Адрес для ввода вручную</span><b>{url}</b></footer>
  </main>;
}
function App(){
  const [message,msg]=useState("Запуск движка на телевизоре…"),[pair,setPair]=useState(""),[qr,setQr]=useState("");
  const [entry,setEntry]=useState<Entry|null>(null),[telemetry,setTelemetry]=useState<Entry|null>(null);
  const [file,setFile]=useState<FileInfo|null>(null),[phase,setPhase]=useState<Phase>("preload"),[percent,setPercent]=useState<number|null>(null);
  const [controls,setControls]=useState(false),[menu,setMenu]=useState<""|"AUDIO"|"TEXT">("");
  const [paused,setPaused]=useState(false),[tracks,setTracks]=useState<Track[]>([]),[active,setActive]=useState<Track[]>([]);
  const [sub,setSub]=useState(""),[times,setTimes]=useState([0,0]),[elapsed,setElapsed]=useState(0),[idle,setIdle]=useState(0);
  const [estimate,setEstimate]=useState<SpeedEstimate>(null),[dismissed,setDismissed]=useState(false);
  const startup=useRef({meter:new StartupSpeed(),duration:0,readyAt:0,done:false}).current;
  const [bufferEnd,setBufferEnd]=useState<number|null>(null);
  const playback=useRef({file:null as FileInfo|null,session:"",seek:0,seeking:false,reader:0,afterReader:0}).current;
  const [history,setHistory]=useState<Recent[]>([]),[title,setTitle]=useState(""),[preview,setPreview]=useState<number|null>(null);
  const session=useRef({input:"",resume:null as Recent|null,item:null as Recent|null,preview:null as number|null,
    checkpoint:0,clockReady:false,drop:Promise.resolve() as Promise<unknown>,focus:"",pendingInput:""}).current;
  const [notice,setNotice]=useState("");
  const s=useRef({hash:"",file:false,ready:false,adding:false,alive:true,gen:0,code:"",ip:"",subtitles:true,
    controls:false,menu:"",paused:false,hideTimer:0,subTimer:0,started:0,last:0,progress:"",preload:null as AbortController|null}).current;
  function panel(visible:boolean,section:""|"AUDIO"|"TEXT"=""){
    clearTimeout(s.hideTimer);s.controls=visible;s.menu=section;setControls(visible);setMenu(section);
    if(!visible){session.preview=null;setPreview(null);}
    if(visible && !section && session.preview===null && !s.paused && s.ready)s.hideTimer=window.setTimeout(()=>panel(false),4500);
  }
  function resetActivity(){
    s.progress="";s.started=s.last=Date.now();setElapsed(0);setIdle(0);
  }
  function sample(info:Entry){
    const now=Date.now(),mark=[info.stat,info.bytes_read_data,info.head_done,info.tail_done].join("/");
    if(mark!==s.progress){s.progress=mark;s.last=now;}
    setElapsed(Math.floor((now-s.started)/1000));setIdle(Math.floor((now-s.last)/1000));setTelemetry(info);
  }
  function checkpoint(force=false){
    if(!session.item || !session.clockReady || !s.ready || playback.seeking || (!force && Date.now()-session.checkpoint<5000))return;
    try{
      const position=av.getCurrentTime(), duration=av.getDuration();
      if(position<0 || duration<=0)return;
      session.item={...session.item,position,duration,updated:Date.now()};session.checkpoint=Date.now();
      void saveRecent(session.item).catch(historyError);
    }catch{}
  }
  function historyError(e:unknown){setNotice("История просмотра недоступна. "+String(e));}
  function loadHistory(){void recents().then(setHistory).catch(historyError);}
  async function forget(hash:string){
    try{await removeRecent(hash);setHistory(items=>items.filter(r=>r.hash!==hash));}
    catch(e){historyError(e);throw e;}
  }
  function changePreview(value:number|null){
    session.preview=value;setPreview(value);panel(true);
  }
  function closeMenu(){
    session.focus=s.menu==="AUDIO"?"audio":"subs";panel(true);
  }
  function closePlayer(){
    checkpoint(true);session.item=null;session.clockReady=false;session.focus="";
    Object.assign(startup,{meter:new StartupSpeed(),duration:0,readyAt:0,done:false});
    setEstimate(null);setDismissed(false);
    s.gen++;s.file=s.ready=s.paused=false;playback.file=null;setBufferEnd(null);
    s.preload?.abort();s.preload=null;clearTimeout(s.subTimer);panel(false);
    try{av.close();}catch{}
    document.getElementById("av")!.style.visibility="hidden";
    setFile(null);setTracks([]);setActive([]);setSub("");setPaused(false);setNotice("");setTimes([0,0]);
  }
  function release(){
    const hash=s.hash;session.resume=null;session.input="";s.hash="";s.code="";s.adding=false;closePlayer();setEntry(null);setTelemetry(null);
    msg(scanMessage);
    loadHistory();if(hash)session.drop=fetch(api+"/torrents",{method:"POST",body:JSON.stringify({action:"drop",hash})}).catch(console.error);
  }
  function refreshTracks(){
    setTracks(av.getTotalTrackInfo().filter((t:Track)=>t.type==="TEXT"||t.type==="AUDIO"));
    setActive(av.getCurrentStreamInfo());
  }
  async function play(f:FileInfo,resume?:Recent,sourceEntry:Entry|null=entryRef.current){
    const basename=f.path.split("/").pop()!;
    let fallback=pretty(basename);
    if(sourceEntry?.file_stats?.filter(v=>movie.test(v.path)).length===1){
      let dn="";
      if(session.input.startsWith("magnet:"))try{dn=new URL(session.input).searchParams.get("dn")||"";}catch{}
      const candidate=dn||sourceEntry.title||sourceEntry.name||"";
      if(candidate && !/^[0-9a-f]{40}$/i.test(candidate) && (candidate.includes(" / ") || /^([0-9a-f]{16,}|video|movie|film)$/i.test(fallback)))
        fallback=pretty(candidate.split(" / ")[0])||fallback;
    }
    closePlayer();s.file=true;s.subtitles=true;resetActivity();setTelemetry(null);setFile(f);setPhase("preload");setPercent(null);
    const gen=s.gen;
    const previous=resume??await recentByHash(s.hash).catch(e=>{historyError(e);return undefined;});
    if(gen!==s.gen)return;
    const item:Recent={tracksByFile:previous?.tracksByFile,hash:s.hash,path:f.path,title:resume?.title||fallback,position:resume?.position||0,duration:resume?.duration||0,updated:Date.now()};
    startup.duration=previous?.path===f.path ? previous.duration : 0;
    session.item=item;session.checkpoint=0;session.clockReady=false;setTitle(item.title);
    void saveRecent(item,session.input).catch(historyError);
    const current=()=>s.gen===gen, fail=(e:unknown)=>{if(current()){closePlayer();msg("Не удалось начать просмотр. "+String(e));}};
    Object.assign(playback,{file:f,session:Date.now().toString(36)+"-"+gen,seek:0,seeking:false,reader:0,afterReader:0});
    const url="/stream/"+encodeURIComponent(f.path.split("/").pop()!)+"?link="+s.hash+"&index="+f.id;
    try{
      s.preload=new AbortController();
      await json(url+"&preload",undefined,s.preload.signal);
      if(!current())return;
      s.preload=null;setPhase("prepare");av.open(api+url+"&play&session="+playback.session);
      document.getElementById("av")!.style.visibility="visible";
      av.setDisplayRect(0,0,1920,1080);av.setDisplayMethod("PLAYER_DISPLAY_MODE_LETTER_BOX");
      for(const [kind,seconds] of [["PLAYER_BUFFER_FOR_PLAY",12],["PLAYER_BUFFER_FOR_RESUME",16]] as const){
        try{av.setBufferingParam(kind,"PLAYER_BUFFER_SIZE_IN_SECOND",seconds);}catch(e){console.warn("AVPlay buffer",kind,String(e));}
      }
      av.setListener({
        onbufferingstart:()=>{if(current()){resetActivity();setPercent(null);setPhase(s.ready?"buffer":"prepare");}},
        onbufferingprogress:(value:number)=>{if(current())setPercent(value);},
        onbufferingcomplete:()=>{if(current() && s.ready)setPhase("playing");},
        onstreamcompleted:()=>{if(current()){
          session.clockReady=false;if(session.item)void saveRecent({...session.item,position:0,updated:Date.now()}).catch(historyError);
          release();
        }},
        onerror:fail,
        onsubtitlechange:(duration:number,value:string)=>{
          if(!current())return;clearTimeout(s.subTimer);setSub(s.subtitles?value.replace(/\0/g,""):"");
          s.subTimer=window.setTimeout(()=>setSub(""),duration);
        }
      });
      av.prepareAsync(()=>{
        if(!current())return;
        try{
          startup.readyAt=performance.now();
          try{startup.duration=av.getDuration() || startup.duration;}catch{}
          setEstimate(startup.meter.estimate(f.length,startup.duration));
          av.play();s.ready=true;setPhase("playing");restoreTracks(item);refreshTracks();setTimes([av.getCurrentTime(),av.getDuration()]);
          if(item.position>0)seekTo(item.position,ok=>{session.clockReady=ok;});
          else session.clockReady=true;
          panel(true);
        }
        catch(e){fail(e);}
      },fail);
    }catch(e){fail(e);}
  }
  async function add(input:string,resume?:Recent){
    s.adding=true;session.input=input;session.resume=resume||null;setNotice("");setQr("");setPair("");s.code="";resetActivity();msg("Открываем торрент…");
    const gen=s.gen;
    try{
      await session.drop;if(gen!==s.gen)return;
      const info:Entry=await json("/torrents",{action:"add",link:input,save_to_db:false},AbortSignal.timeout(85000));
      if(s.gen!==gen)return;
      if(!info.hash)throw Error("Не получен идентификатор торрента");
      s.adding=false;s.hash=info.hash;showFiles(info);
    }catch(e){if(s.gen===gen)msg(String(e));}finally{if(s.gen===gen)s.adding=false;}
  }
  async function openRecent(r:Recent){
    if(s.hash||s.adding)return;
    const gen=++s.gen;s.adding=true;
    try{const link=await original(r.hash);if(gen===s.gen)await add(link,r);}
    catch(e){if(gen===s.gen){s.adding=false;msg(String(e));}}
  }
  function showFiles(info:Entry){
    sample(info);
    if(!info.file_stats?.length){
      msg(info.stat===4?"Движок завершил поиск. Откройте торрент ещё раз.":info.active_peers?"Получаем список файлов от пиров…":"Ищем пиров для получения списка файлов…");
      return;
    }
    setEntry(info);
    const files=info.file_stats.filter(f=>movie.test(f.path));
    const resume=session.resume;session.resume=null;
    const last=resume && files.find(f=>f.path===resume.path);
    if(last)void play(last,resume!,info);
    else if(files.length===1)void play(files[0],undefined,info);else msg(files.length?"Выберите видео":"В раздаче нет видеофайлов");
  }
  const entryRef=useRef(entry);entryRef.current=entry;
  useEffect(()=>{
    loadHistory();
    async function run(){
      let launchError="";
      try{tizen.application.launch("TvPeerPlay.TorrStreamTorrServer",()=>{},(e:any)=>{launchError=e.message;});}catch(e){launchError=String(e);}
      try{s.ip=webapis.network.getIp();}catch{}
      const hosts=["127.0.0.1",s.ip].filter(Boolean);
      for(let i=0;i<18;i++){
        api="http://"+hosts[i%hosts.length]+":17853";
        try{if(!(await fetch(api+"/echo",{signal:AbortSignal.timeout(1200)})).ok)throw Error();break;}
        catch{if(i===17)throw Error("Служба недоступна. "+launchError);await sleep(650);}
      }
      msg(scanMessage);
      while(s.alive){
        const gen=s.gen;
        try{
          if(!s.hash && !s.adding){
            if(session.pendingInput){const saved=session.pendingInput;session.pendingInput="";await add(saved);continue;}
            const result=await json("/pair",{});
            if(s.gen!==gen||s.adding||s.hash){if(result.input)session.pendingInput=result.input;continue;}
            if(result.input){await add(result.input);continue;}
            if(s.code!==result.code){
              s.code=result.code;const url="http://"+s.ip+":17853/send/"+result.code;
              setPair(url);setQr(await QRCode.toDataURL(url,{scale:12,margin:4}));
            }
          }else if(s.hash){
            const seek=playback.seek, f=playback.file;
            const sampling=s.ready && f && !playback.seeking;
            const duration=sampling?av.getDuration():0, position=sampling?av.getCurrentTime():0;
            let available=0;
            if(sampling)try{available=tizen.systeminfo.getAvailableMemory();}catch{}
            const tracking=duration>0 && f && f.length>0 ? {
              file_id:f.id,session:playback.session,after_reader:playback.afterReader,paused:s.paused,available_ram:available,
              position_bytes:Math.floor(f.length*Math.min(1,Math.max(0,position/duration)))
            } : undefined;
            const info:Entry=await json("/torrents",{action:"get",hash:s.hash,watching:true,file_id:f?.id,...tracking});
            if(gen!==s.gen)continue;
            if(f && !startup.done){
              const now=performance.now();
              if(startup.readyAt && now-startup.readyAt>30000){
                startup.done=true;setEstimate(null);
              }else{
                startup.duration=duration || info.duration_ms || startup.duration;
                startup.meter.sample(now,info.bytes_read_data,info.requesting===true && !s.paused && !playback.seeking && seek===playback.seek);
                setEstimate(startup.meter.estimate(f.length,startup.duration));
              }
            }
            if(info.media_title && session.item){
              const raw=info.media_title.trim();
              const name=(/2160p|1080[pi]|BDRemux|Blu[ .-]?ray|WEB[ .-]?DL/i.test(raw)?pretty(raw):raw)||session.item.title;
              if(name!==session.item.title){session.item={...session.item,title:name};setTitle(name);void saveRecent(session.item).catch(historyError);}
            }
            if(!entryRef.current && !s.file)showFiles(info);else sample(info);
            if(tracking && f && seek===playback.seek && !playback.seeking){
              playback.reader=info.reader_sequence??playback.reader;
              setTimes([position,duration]);checkpoint();
              // With VBR the mean-bitrate offset can miss the verified window. The
              // contiguous run at AVPlay’s actual HTTP cursor is an independent reserve.
              const byteAhead=Math.max(0,(info.buffer_end??tracking.position_bytes)-tracking.position_bytes,info.reader_ahead??0);
              setBufferEnd(info.buffer_end===undefined && info.reader_ahead===undefined ? null :
                Math.min(duration,position+duration*byteAhead/f.length));
            }
          }
        }catch(e){if(gen===s.gen){if(s.file){setBufferEnd(null);setNotice("Нет обновления от движка. "+String(e));}else msg(String(e));}}
        await sleep(1000);
      }
    }
    run().catch(e=>msg(String(e)));
    let swallowOK=false;
    function key(e:KeyboardEvent){
      const code=e.keyCode;
      if(e.type==="keyup"){if(code===13 && swallowOK){e.preventDefault();swallowOK=false;}return;}
      if(code===10009 || code===27){
        e.preventDefault();
        if(s.menu)closeMenu();else if(session.preview!==null){changePreview(null);document.getElementById("transport")?.focus();}
        else if(s.file)release();
        else if(s.hash||s.adding)release();else tizen.application.getCurrentApplication().exit();
        return;
      }
      const advisory=document.querySelector<HTMLElement>(".speed-actions");
      if(advisory && (code===13 || (code>=37 && code<=40))){
        e.preventDefault();
        const choices=Array.from(advisory.querySelectorAll("button"));
        const index=choices.indexOf(document.activeElement as HTMLButtonElement);
        if(code===13){
          if(!e.repeat){swallowOK=true;choices[Math.max(0,index)].click();}
        }else choices[code===37 || code===38 ? 0 : 1].focus();
        return;
      }
      if(code===13 && swallowOK){e.preventDefault();return;}
      if(s.file && !s.controls && code===13){
        e.preventDefault();swallowOK=true;panel(true);return;
      }
      if(s.controls && !s.menu && s.ready){
        const rail=document.getElementById("timeline");
        const onRail=rail && document.activeElement===rail;
        if(onRail && (code===37||code===39||code===13||code===40)){
          e.preventDefault();
          if(code===37||code===39){
            const duration=av.getDuration(),step=e.repeat?Math.max(15000,duration/100):15000;
            changePreview(Math.max(0,Math.min(duration-500,(session.preview??av.getCurrentTime())+(code===37?-step:step))));
          }else{
            if(code===13 && session.preview!==null)seekTo(session.preview);
            if(code===13)swallowOK=true;
            changePreview(null);document.getElementById("transport")?.focus();
          }
          return;
        }
        if(code===38 && rail){e.preventDefault();rail.focus();changePreview(av.getCurrentTime());return;}
        if(code===13 || (code>=37 && code<=40))panel(true);
      }
      const buttons=Array.from(document.querySelectorAll<HTMLButtonElement>(s.menu?".tracklist button":"button:not([disabled])"));
      if(code>=37 && code<=40 && buttons.length){
        e.preventDefault();const i=buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[i<0?0:(i+(code<=38?-1:1)+buttons.length)%buttons.length].focus();
      }
    }
    const onHide=()=>{if(document.hidden)checkpoint(true);};
    const onExit=()=>checkpoint(true);
    document.addEventListener("visibilitychange",onHide);window.addEventListener("pagehide",onExit);
    document.addEventListener("keydown",key);document.addEventListener("keyup",key);
    return ()=>{s.alive=false;document.removeEventListener("visibilitychange",onHide);window.removeEventListener("pagehide",onExit);document.removeEventListener("keydown",key);document.removeEventListener("keyup",key);closePlayer();};
  },[]);
  const warning=Boolean(estimate?.slow && !dismissed && !paused && !menu && preview===null);
  useEffect(()=>{
    let el:HTMLElement|null=null;
    if(warning)el=document.querySelector(".speed-actions button");
    else if(menu)el=document.querySelector('.tracklist [aria-pressed="true"]')||document.querySelector(".tracklist button");
    else if(controls)el=document.getElementById(session.focus||"transport");
    else if(!file && !document.activeElement?.closest(".recent-list"))el=document.querySelector("button:not([disabled])");
    session.focus="";el?.focus();
  },[file,entry,controls,menu,Boolean(qr),history.length,warning,warning && (phase==="preload" || phase==="prepare")]);
  function togglePause(){try{
    if(s.paused)av.play();else av.pause();s.paused=!s.paused;setPaused(s.paused);checkpoint(true);panel(true);
  }catch(e){setNotice(String(e));}}
  function seekTo(ms:number,complete?:(ok:boolean)=>void){
    if(playback.seeking)return;
    const gen=s.gen;
    function done(error?:unknown){
      if(gen!==s.gen)return;
      playback.seeking=false;
      if(error)setNotice("Не удалось перемотать. "+String(error));
      else {session.clockReady=true;setNotice("");setTimes([av.getCurrentTime(),av.getDuration()]);checkpoint(true);}
      complete?.(!error);
    }
    try{
      const duration=av.getDuration(),target=Math.max(0,Math.min(duration-500,ms));
      playback.seek++;playback.seeking=true;playback.afterReader=playback.reader;
      setBufferEnd(null);
      av.seekTo(target,()=>done(),done);
    }catch(e){done(e);}
  }
  function selectTrack(t:Track|null){
    if(!t){av.setSilentSubtitle(true);s.subtitles=false;setSub("");}
    else{av.setSelectTrack(t.type,t.index);if(t.type==="TEXT"){av.setSilentSubtitle(false);s.subtitles=true;}}
  }
  function restoreTracks(item:Recent){
    const saved=item.tracksByFile?.[item.path];
    if(!saved)return;
    const available:Track[]=av.getTotalTrackInfo();
    for(const kind of ["AUDIO","TEXT"] as const){
      const index=saved[kind];
      if(index===undefined)continue;
      const track=available.find(t=>t.type===kind && t.index===index);
      try{
        if(track)selectTrack(track);
        else if(kind==="TEXT" && index===null)selectTrack(null);
      }catch(e){setNotice("Не удалось восстановить дорожку. "+String(e));}
    }
  }
  function choose(t:Track|null){try{
    selectTrack(t);
    const item=session.item;
    if(item){
      const choice={...item.tracksByFile?.[item.path],[t?.type??"TEXT"]:t?.index??null};
      session.item={...item,tracksByFile:{...item.tracksByFile,[item.path]:choice}};
      void saveRecent(session.item).catch(historyError);
    }
    refreshTracks();setNotice("");closeMenu();
  }catch(e){setNotice("Не удалось включить дорожку. "+String(e));}}
  const network=telemetry?mib(telemetry.download_speed)+" МиБ/с · пиров "+(telemetry.active_peers||0):"Подключаемся к движку";
  const discovery=telemetry?.stat===1 ? " · адресов в очереди "+(telemetry.pending_peers??0)+" · узлов DHT "+(telemetry.dht_nodes??0) : "";
  const activity="Ожидание "+elapsed+" с"+(idle>=3?" · без новых данных "+idle+" с":"");
  const ready=phase==="playing"||phase==="buffer";
  const throughput=file && times[1]>0?" · фильму в среднем нужно "+(file.length/(times[1]/1000)/1048576).toFixed(1)+" МиБ/с":"";
  if(!file && qr && !s.hash)return <PairScreen url={pair} qr={qr} message={notice||message} items={history} open={openRecent} remove={forget}/>;
  if(!file){
    const videos=entry?.file_stats?.filter(f=>movie.test(f.path))||[];
    return <main className="screen library"><Brand/>
      <section className={videos.length?"library-body":"library-body waiting"}>
        <h1 className="status">{message}</h1>
        {videos.length>0 && <Files files={videos} play={play}/>}
      </section>
      <footer className="screen-foot">
        {telemetry&&<span className="stats">{network}{!entry && discovery+" · "+activity}</span>}
        {s.hash&&<button onClick={release}>Другой торрент</button>}
      </footer></main>;
  }
  const ahead=Math.max(0,(bufferEnd??times[0])-times[0]);
  const pct=(value:number)=>100*Math.max(0,Math.min(1,value/times[1]))+"%";
  function icon(name:IconName,label:string,click:()=>void,id:string=name){
    return <button className="icon-button" type="button" id={id} aria-label={label} title={label} onClick={click}><Icon name={name}/></button>;
  }
  const speedCard=<aside className={"speed-card"+(warning?" warning":"")} aria-label="Оценка скорости">
    <strong>{warning?"Возможны паузы":estimate?"Скорость загрузки":"Оцениваем скорость…"}</strong>
    {estimate && <p>Получаем {mib(estimate.measured)} МиБ/с · фильму нужно около {mib(estimate.required)} МиБ/с.</p>}
    {warning && <><p>Для плавного просмотра лучше выбрать раздачу поменьше.</p>
      <div className="speed-actions"><button onClick={()=>setDismissed(true)}>Смотреть всё равно</button>
        <button onClick={release}>Другой торрент</button></div></>}
  </aside>;
  const initial=phase==="preload" || phase==="prepare";
  return <div className="cinema"><div className={'subtitle'+(controls?' raised':'')}>{sub}</div>
    {phase!=="playing"&&<Loading titleText={title} phase={phase} info={telemetry} percent={percent} network={network+throughput} activity={activity} assessment={dismissed?null:speedCard}/>}
    {!initial && warning && <div className="speed-overlay">{speedCard}</div>}
    {controls&&<section className="watch">
      {menu&&<aside className="track-pop"><strong>{menu==="AUDIO"?"Звуковая дорожка":"Субтитры"}</strong><div className="tracklist">
        {menu==="TEXT"&&<button aria-pressed={!s.subtitles} onClick={()=>choose(null)}>Без субтитров</button>}
        {tracks.filter(t=>t.type===menu).map(t=><button key={t.index} aria-pressed={(menu!=="TEXT"||s.subtitles)&&active.some(a=>a.type===menu&&a.index===t.index)} onClick={()=>choose(t)}>{trackLabel(t)}</button>)}
        <button onClick={closeMenu}>Закрыть</button></div></aside>}
      <div className="watch-heading"><div className="title">{title}</div>
        {ready&&<div className="reserve" aria-label="Буфер на ближайшую минуту">
          <i><b style={{width:Math.min(100,ahead/60000*100)+"%"}}/></i>
          <span>{bufferEnd===null?"Оцениваем буфер…":"Буфер ≈ "+Math.round(ahead/1000)+" с · до "+clock(bufferEnd)}</span>
        </div>}
      </div>
      {ready && times[1]>0 && <div className="timeline">
        <span>{clock(preview??times[0])}</span>
        <div id="timeline" className="timeline-hit" role="slider" tabIndex={0} aria-label="Перемотка" aria-valuemin={0} aria-valuemax={Math.round(times[1]/1000)}
          aria-valuenow={Math.round((preview??times[0])/1000)} aria-valuetext={clock(preview??times[0])}
          onClick={e=>{const box=e.currentTarget.getBoundingClientRect();seekTo(times[1]*(e.clientX-box.left)/box.width);changePreview(null);}}>
          <div className="rail">{bufferEnd!==null && <span className="downloaded" style={{width:pct(bufferEnd)}}/>}
            <span className="played" style={{width:pct(times[0])}}/></div>
          <i className="playhead" style={{left:pct(preview??times[0])}}/>
          {preview!==null&&<b className="seek-label" style={{left:Math.max(8,Math.min(92,preview/times[1]*100))+"%"}}>{clock(preview)} · OK</b>}
        </div><span>{clock(times[1])}</span></div>}
      <div className="control-row"><div className="control-side">
        {icon("home","На главный экран",release)}
        {(entry?.file_stats?.filter(f=>movie.test(f.path)).length||0)>1&&icon("files","К списку файлов",()=>{closePlayer();msg("Выберите видео");})}
      </div><div className="transport">{ready&&<>
        {icon("back","Назад на 15 секунд",()=>seekTo(av.getCurrentTime()-15000))}
        {icon(paused?"play":"pause",paused?"Продолжить":"Пауза",togglePause,"transport")}
        {icon("forward","Вперёд на 15 секунд",()=>seekTo(av.getCurrentTime()+15000))}</>}</div>
      <div className="control-side right">{ready&&<>
        {tracks.some(t=>t.type==="AUDIO")&&icon("audio","Звуковая дорожка",()=>panel(true,"AUDIO"))}
        {tracks.some(t=>t.type==="TEXT")&&icon("subs","Субтитры",()=>panel(true,"TEXT"))}</>}</div></div>
      {notice&&<small>{notice}</small>}
    </section>}</div>;
}
createRoot(document.getElementById("root")!).render(<App/>);
