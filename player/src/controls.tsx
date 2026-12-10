import React from "react";
export type IconName="back"|"forward"|"play"|"pause"|"audio"|"subs"|"home"|"files";
export function Icon({name}:{name:IconName}){
  const paths:Partial<Record<IconName,React.ReactNode>>={
    play:<path fill="currentColor" stroke="none" d="M9 5.5a1 1 0 0 1 1.5-.9l12 7.5a1 1 0 0 1 0 1.8l-12 7.5a1 1 0 0 1-1.5-.9Z"/>,
    pause:<g fill="currentColor" stroke="none"><rect x="7" y="5" width="5" height="17" rx="1.2"/><rect x="16" y="5" width="5" height="17" rx="1.2"/></g>,
    audio:<><path d="M3 11h4l5-4v14l-5-4H3zM16 10a6 6 0 0 1 0 8M19 6a11 11 0 0 1 0 16"/></>,
    subs:<><rect x="3" y="5" width="22" height="17" rx="3"/><path d="M7 13h3m4 0h6M7 17h7m4 0h3"/></>,
    home:<><path d="m3 13 11-9 11 9M6 11v12h6v-7h4v7h6V11"/></>,
    files:<><rect x="3" y="5" width="22" height="17" rx="3"/><path d="M8 10h1m4 0h7M8 16h1m4 0h7"/></>
  };
  return <svg viewBox="0 0 28 28" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {name==="back"||name==="forward"?<><g transform={name==="forward"?"translate(28 0) scale(-1 1)":undefined}><path d="M7 7.5a10 10 0 1 1-2 12M7 3v5.4h5"/></g><text x="14" y="18.7" textAnchor="middle" stroke="none" fill="currentColor" fontSize="10.4" fontWeight="600">15</text></>:paths[name]}
  </svg>;
}
export function pretty(value:string){
  const raw=value.replace(/\.(mkv|mp4|mov|m4v|webm|ts|m2ts|avi|mpg|mpeg)$/i,"").trim();
  const cleaned=raw.replace(/[._]+/g," ").replace(/\s*[[(](?:19|20)\d{2}(?:[,\s)\]].*)?$/,"")
    .replace(/(?:^|[\s[(\-])(?:Hybrid(?=\s+(?:2160p|1080p|UHD))|2160p|1080[pi]|720p|480p|UHD|BD[ -]?Remux|Blu[ -]?Ray|WEB[ .-]?DL|HEVC|HDR10\+?|x26[45]|H[ .]?26[45]|DVDRip)\b.*/i,"")
    .replace(/\s+(?:19|20)\d{2}\s*$/,"").replace(/[\s[(\-]+$/,"").replace(/\s+/g," ").trim();
  return cleaned||raw;
}
