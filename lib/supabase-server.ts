import "server-only";
import { cookies } from "next/headers";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const configured = () => Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY);
export function appOrigin() {
  const value = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3000";
  const origin = new URL(value);
  if (origin.protocol !== "https:" && !["localhost","127.0.0.1"].includes(origin.hostname)) throw new HttpError(503,"Configure an HTTPS APP_URL.");
  return origin.origin;
}
const base = () => {
  if (!configured()) throw new HttpError(503,"Supabase is not configured. Add the server environment variables.");
  return process.env.SUPABASE_URL!.replace(/\/$/,"");
};
export function apiHeaders(service = false, token?: string) {
  const key = service ? process.env.SUPABASE_SERVICE_ROLE_KEY! : process.env.SUPABASE_ANON_KEY!;
  return {apikey:key, Authorization:"Bearer "+(token || key)};
}
export async function supFetch(path:string, init:RequestInit={}, service=false, token?:string) {
  const url=base()+path;
  const headers=new Headers(apiHeaders(service,token));
  new Headers(init.headers).forEach((v,k)=>headers.set(k,v));
  return fetch(url,{...init,headers,cache:"no-store"});
}
export async function auth(path:string, body?:unknown, token?:string, method="POST") {
  const r=await supFetch("/auth/v1/"+path,{method,headers:{"Content-Type":"application/json"},...(body!==undefined?{body:JSON.stringify(body)}:{})},false,token);
  const data=await r.json().catch(()=>({}));
  if(!r.ok) throw new HttpError(r.status>=500?503:r.status===429?429:400, data.msg || data.message || data.error_description || "Authentication failed.");
  return data;
}
const ACCESS="ss_access", REFRESH="ss_refresh";
function options(maxAge:number) {
  return {httpOnly:true,secure:appOrigin().startsWith("https:"),sameSite:"lax" as const,path:"/",maxAge};
}
export async function session(data:any) {
  if(!data.access_token || !data.refresh_token) return;
  const jar=await cookies();
  jar.set(ACCESS,data.access_token,options(Math.min(Number(data.expires_in)||3600,3600)));
  jar.set(REFRESH,data.refresh_token,options(60*60*24*30));
}
export async function clearSession() {
  const jar=await cookies();
  jar.set(ACCESS,"",options(0));jar.set(REFRESH,"",options(0));
}
export async function identity() {
  const jar=await cookies();
  let token=jar.get(ACCESS)?.value;
  if(token) {
    const result=await supFetch("/auth/v1/user",{},false,token);
    if(result.ok) return {user:await result.json(),token};
    if(![401,403].includes(result.status)) throw new HttpError(503,"Authentication service temporarily unavailable.");
  }
  const refresh=jar.get(REFRESH)?.value;
  if(!refresh) return null;
  try {
    const data=await auth("token?grant_type=refresh_token",{refresh_token:refresh});
    await session(data); token=data.access_token;
    if(!token) return null;
    const result=await supFetch("/auth/v1/user",{},false,token);
    if(!result.ok) return null;
    return {user:await result.json(),token};
  } catch(e) {
    if(e instanceof HttpError && e.status>=500) throw e;
    // Don't clear a refresh token on a concurrent refresh failure.
    return null;
  }
}
type Filters = Record<string,string>;
export async function db(table:string, filters:Filters={}, method="GET", body?:unknown, prefer?:string) {
  const query=new URLSearchParams(filters).toString();
  const r=await supFetch("/rest/v1/"+table+(query?"?"+query:""),{
    method,headers:{"Content-Type":"application/json",...(prefer?{Prefer:prefer}:{})},
    ...(body!==undefined?{body:JSON.stringify(body)}:{})
  },true);
  if(!r.ok) { console.error("Supabase operation failed",table,method,r.status); throw new HttpError(503,"Unable to complete the database operation."); }
  const content=await r.text();return content?JSON.parse(content):[];
}
export const eq=(x:string)=>"eq."+x;
export async function one(table:string,filters:Filters) { return (await db(table,{...filters,limit:"1"}))[0] || null; }
export async function currentUser() {
  const ident=await identity();if(!ident) return null;
  const u=ident.user;
  if(!u.email_confirmed_at) return null;
  const name=String(u.user_metadata?.name||u.email?.split("@")[0]||"Singer").trim().slice(0,80)||"Singer";
  await db("profiles",{on_conflict:"id"},"POST",{id:u.id,name},"resolution=ignore-duplicates,return=minimal");
  const profile=await one("profiles",{id:eq(u.id),select:"id,name,bio"});
  const admin=Boolean(await one("admins",{user_id:eq(u.id),select:"user_id"}));
  return {...profile,admin};
}
export const bucket = "sursathi-media";
export const mediaKey=(url:string)=>url.match(/^\/api\/media\/([a-f0-9-]{36})$/i)?.[1];
export async function removeMedia(url:string) {
  const key=mediaKey(url);if(!key)return;
  const r=await supFetch("/storage/v1/object/"+bucket,{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({prefixes:[key]})},true);
  if(!r.ok) console.error("Storage cleanup failed",r.status);
}
export async function storeMedia(file:FormDataEntryValue|null,kind:"image"|"audio") {
  if(!(file instanceof File)||!file.size) throw new HttpError(400,"Choose a file first.");
  const allowed=kind==="image"?["image/jpeg","image/png","image/webp"]:["audio/mpeg","audio/mp3","audio/wav","audio/x-wav","audio/webm","audio/ogg","audio/mp4","audio/aac","audio/flac","video/webm","video/mp4"];
  const type=file.type.split(";")[0].toLowerCase();
  if(file.size>(kind==="image"?5:25)*1024*1024||!allowed.includes(type)) throw new HttpError(400,"Unsupported file type or file too large (audio 25 MB, artwork 5 MB).");
  const key=crypto.randomUUID();
  const r=await supFetch("/storage/v1/object/"+bucket+"/"+key,{method:"POST",headers:{"Content-Type":type,"x-upsert":"false"},body:await file.arrayBuffer()},true);
  if(!r.ok) throw new HttpError(503,"Unable to store the media file. Check the storage bucket and limits.");
  return "/api/media/"+key;
}
export function assertOrigin(req:Request) {
  if(req.headers.get("origin")!==appOrigin()) throw new HttpError(403,"Invalid request origin. Verify APP_URL.");
}
