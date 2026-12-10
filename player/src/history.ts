type TrackChoice={AUDIO?:number,TEXT?:number|null};
export type Recent={hash:string,path:string,title:string,position:number,duration:number,updated:number,tracksByFile?:Record<string,TrackChoice>};
let connection:Promise<IDBDatabase>|undefined;
function database(){
  if(!connection)connection=new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open("torrent-player-history",1);
    req.onupgradeneeded=()=>{for(const store of ["recent","source"])req.result.createObjectStore(store);};
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>{connection=undefined;reject(req.error);};
  });
  return connection;
}
export async function recents(){
  const db=await database();
  return new Promise<Recent[]>((resolve,reject)=>{
    const req=db.transaction("recent").objectStore("recent").getAll();
    req.onsuccess=()=>resolve((req.result as Recent[]).sort((a,b)=>b.updated-a.updated));
    req.onerror=()=>reject(req.error);
  });
}
export async function recentByHash(hash:string){
  const db=await database();
  return new Promise<Recent|undefined>((resolve,reject)=>{
    const req=db.transaction("recent").objectStore("recent").get(hash);
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
}
export async function original(hash:string){
  const db=await database();
  return new Promise<string>((resolve,reject)=>{
    const req=db.transaction("source").objectStore("source").get(hash);
    req.onsuccess=()=>req.result?resolve(req.result):reject(Error("Не найден сохранённый торрент"));
    req.onerror=()=>reject(req.error);
  });
}
export async function removeRecent(hash:string){
  const db=await database();
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(["recent","source"],"readwrite");
    tx.objectStore("recent").delete(hash);
    tx.objectStore("source").delete(hash);
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error||Error("Не удалось удалить торрент из недавних"));
  });
}
export async function saveRecent(item:Recent,source?:string){
  const db=await database();
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(source?["recent","source"]:["recent"],"readwrite");
    const list=tx.objectStore("recent");
    list.put(item,item.hash);
    if(source){
      const originals=tx.objectStore("source");
      originals.put(source,item.hash);
      const req=list.getAll();
      req.onsuccess=()=>{for(const old of (req.result as Recent[]).sort((a,b)=>b.updated-a.updated).slice(12)){
        list.delete(old.hash);originals.delete(old.hash);
      }};
    }
    tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error||Error("Не удалось сохранить историю"));
  });
}
