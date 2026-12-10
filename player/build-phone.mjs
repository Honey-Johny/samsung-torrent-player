// The TV serves a single document from a one-use URL. Inline the same local
// fonts and icon as the widget so a phone doesn't need additional requests.
import {readFileSync,writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
const source=path=>fileURLToPath(new URL(path,import.meta.url));
const data=(path,type)=>"data:"+type+";base64,"+readFileSync(source(path)).toString("base64");
const fonts=readFileSync(source("widget/fonts/fonts.css"),"utf8").replace(/url\('\.\/([^']+)'\)/g,
  (_,name)=>"url('"+data("widget/fonts/"+name,"font/woff2")+"')");
const html=readFileSync(source("phone.html"),"utf8").replace("{{FONTS}}",()=>fonts)
  .replaceAll("{{ICON}}",data("widget/icon.png","image/png"));
writeFileSync(process.argv[2],'namespace TorrStreamTorrServer { public partial class HttpApi { const string PhonePage = @"'+html.replaceAll('"','""')+'"; } }\n');
