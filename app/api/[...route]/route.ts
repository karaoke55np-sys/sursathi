import { demos } from "../../../lib/demo";
import { appOrigin, assertOrigin, auth, bucket, clearSession, configured, currentUser, db, eq, HttpError, identity, one, removeMedia, session, storeMedia, supFetch } from "../../../lib/supabase-server";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"private, no-store"}});
const str=(x:unknown,n=200)=>String(x??"").trim().slice(0,n);
const uuid=(x:unknown)=>{const s=str(x);if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s))throw new HttpError(400,"Invalid identifier.");return s};
const sid=(x:unknown)=>{const s=str(x);return demos.some(d=>d.id===s)?s:uuid(s)};
const requireUser=(u:any)=>{if(!u)throw new HttpError(401,"Please sign in.")};
const requireAdmin=(u:any)=>{requireUser(u);if(!u.admin)throw new HttpError(403,"Administrator access required.")};
const created=()=>Date.now();
async function songExists(id:string){return demos.find(s=>s.id===id)||await one("songs",{id:eq(id)});}
async function authAction(req:Request,path:string) {
  const body=await req.json();
  const email=str(body.email,254).toLowerCase(),password=String(body.password||"");
  if(path==="logout"){
    const ident=await identity();
    try{if(ident)await auth("logout",{},ident.token);}catch{console.warn("Remote sign-out failed; clearing local session.");}finally{await clearSession();}
    return json({ok:true});
  }
  if(path==="password"){
    const ident=await identity();if(!ident)throw new HttpError(401,"Sign in or follow the password reset email.");
    if(password.length<8||password.length>128)throw new HttpError(400,"Use 8–128 characters.");
    await auth("user",{password},ident.token,"PUT");
    await clearSession();
    return json({ok:true,message:"Password updated. Sign in again."});
  }
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new HttpError(400,"Enter a valid email address.");
  if(path==="recover"){
    await auth("recover?redirect_to="+encodeURIComponent(appOrigin()+"/auth"),{email});
    return json({ok:true,message:"If an account exists, check your email for a reset link."});
  }
  if(password.length<8||password.length>128)throw new HttpError(400,"Use 8–128 characters.");
  if(path==="register"){
    const name=str(body.name,80);
    if(!name)throw new HttpError(400,"Enter a display name.");
    const result=await auth("signup?redirect_to="+encodeURIComponent(appOrigin()+"/auth"),{email,password,data:{name}});
    if(result.access_token)await session(result);
    return json({ok:true,signedIn:!!result.access_token,message:"Check your email to verify your account, then sign in."});
  }
  if(path==="login"){
    const result=await auth("token?grant_type=password",{email,password});
    await session(result);
    return json({ok:true,signedIn:true});
  }
  throw new HttpError(404,"Not found.");
}
async function catalog(){
  // PostgREST may cap individual requests; page the entire catalog.
  const rows:any[]=[];
  for(let offset=0;;offset+=500){
    const batch=await db("songs",{order:"created.desc,id.desc",limit:"500",offset:String(offset)});
    rows.push(...batch);if(batch.length<500)break;
  }
  return [...rows,...demos];
}
async function handle(req:Request){
  const path=new URL(req.url).pathname.replace(/^\/api\/?/,"").split("/");
  const method=req.method;
  if(path[0]==="confirm"&&method==="GET"){
    const url=new URL(req.url),token_hash=url.searchParams.get("token_hash"),type=url.searchParams.get("type");
    if(!token_hash||!["email","signup","recovery"].includes(type||""))return Response.redirect(appOrigin()+"/auth?error=invalid-link");
    try{
      const result=await auth("verify",{token_hash,type});
      if(type==="recovery"){
        await session(result);
        return Response.redirect(appOrigin()+"/auth?mode=reset");
      }
      await clearSession();
      return Response.redirect(appOrigin()+"/auth?confirmed=1");
    }catch{return Response.redirect(appOrigin()+"/auth?error=invalid-link");}
  }
  if(method==="POST"){
    assertOrigin(req);
    const bytes=Number(req.headers.get("content-length")||0);if(bytes>32*1024*1024)throw new HttpError(413,"Upload exceeds the request size limit.");
    if(["login","register","logout","recover","password"].includes(path[0]))return authAction(req,path[0]);
  }
  if(path[0]==="data"&&method==="GET"&&!configured()){
    return json({user:null,songs:demos,posts:[],comments:[],favorites:[],configured:false});
  }
  if(path[0]==="media"&&method==="GET"){
    const key=uuid(path[1]);const url="/api/media/"+key;
    const song=await one("songs",{or:"(audio.eq."+url+",cover.eq."+url+")",select:"id"});
    const post=song?null:await one("performances",{media:eq(url),select:"owner,visibility"});
    if(!song&&!post)throw new HttpError(404,"Not found.");
    if(post&&post.visibility!=="public"){
      const u=await currentUser();if(!u||(u.id!==post.owner&&!u.admin))throw new HttpError(404,"Not found.");
    }
    const headers:Record<string,string>={};const range=req.headers.get("range");if(range)headers.Range=range;
    const res=await supFetch("/storage/v1/object/authenticated/"+bucket+"/"+key,{headers},true);
    if(!res.ok&&res.status!==416)throw new HttpError(404,"Media unavailable.");
    const out=new Headers({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'","Content-Disposition":"inline"});
    for(const k of ["content-type","content-length","content-range","accept-ranges"])if(res.headers.has(k))out.set(k,res.headers.get(k)!);
    return new Response(res.body,{status:res.status,headers:out});
  }
  const u=await currentUser();
  if(method==="GET"&&path[0]==="data"){
    const filters:Record<string,string>=u?{or:"(visibility.eq.public,owner.eq."+u.id+")"}:{visibility:"eq.public"};
    const [songs,posts,favorites]=await Promise.all([catalog(),db("performances",{...filters,select:"*,profiles:profiles!performances_owner_fkey(name),likes:likes!likes_performance_id_fkey(user_id)",order:"created.desc",limit:"300"}),u?db("favorites",{user_id:eq(u.id),select:"song_id",limit:"5000"}):[]]);
    const ids=posts.map((p:any)=>p.id);
    const comments:any[]=[];for(let i=0;i<ids.length;i+=50){comments.push(...await db("comments",{performance_id:"in.("+ids.slice(i,i+50).join(",")+")",select:"*,profiles:profiles!comments_owner_fkey(name)",order:"created.asc",limit:"1000"}));}
    return json({user:u,songs,posts:posts.map((p:any)=>{const{profiles,likes,...rest}=p;return {...rest,name:profiles?.name||"Singer",likes:likes?.length||0,liked:likes?.some((l:any)=>l.user_id===u?.id)||false}}),comments:comments.map((c:any)=>{const{profiles,...rest}=c;return {...rest,name:profiles?.name||"Singer"}}),favorites:favorites.map((f:any)=>f.song_id),configured:true});
  }
  if(method!=="POST")throw new HttpError(404,"Not found.");
  requireUser(u);
  if(path[0]==="profile"){
    const b=await req.json(),name=str(b.name,80);if(!name)throw new HttpError(400,"Name required.");
    await db("profiles",{id:eq(u.id)},"PATCH",{name,bio:str(b.bio,400)},"return=minimal");
  }else if(path[0]==="favorite"){
    const b=await req.json(),id=sid(b.id);
    if(b.active){if(!await songExists(id))throw new HttpError(404,"Song not found.");await db("favorites",{on_conflict:"user_id,song_id"},"POST",{user_id:u.id,song_id:id},"resolution=ignore-duplicates,return=minimal");}
    else await db("favorites",{user_id:eq(u.id),song_id:eq(id)},"DELETE",undefined,"return=minimal");
  }else if(path[0]==="song"){
    requireAdmin(u);const f=await req.formData(),title=str(f.get("title")),nepali=str(f.get("nepali")),artist=str(f.get("artist")),genre=str(f.get("genre"));
    if(!title||!nepali||!artist||!["Folk","Modern","Lok Dohori","Pop","Film","Classical","Bhajan","Rap"].includes(genre)||f.get("rights")!=="on")throw new HttpError(400,"Complete the fields and confirm permissions.");
    const lyrics=str(f.get("lyrics"),30000).split(/\r?\n/).map(l=>{const m=l.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.+)$/);return m?[Number(m[1])*60+Number(m[2]),m[3]]:null}).filter((l):l is (string|number)[]=>!!l).sort((a,b)=>Number(a[0])-Number(b[0]));
    if(!lyrics.length)throw new HttpError(400,"Enter timed lyrics in LRC format.");
    let audio="",cover="";
    try{audio=await storeMedia(f.get("audio"),"audio");const c=f.get("cover");if(c instanceof File&&c.size)cover=await storeMedia(c,"image");
      const duration=Math.max(0,Math.min(86400,Math.round(Number(f.get("duration"))||0)));
      await db("songs",{},"POST",{id:crypto.randomUUID(),title,nepali,artist,genre,audio,cover,lyrics:JSON.stringify(lyrics),duration,created:created()},"return=minimal");
    }catch(e){await Promise.allSettled([removeMedia(audio),removeMedia(cover)]);throw e;}
  }else if(path[0]==="delete-song"){
    requireAdmin(u);const b=await req.json(),id=uuid(b.id),s=await one("songs",{id:eq(id)});if(!s)throw new HttpError(404,"Song not found.");
    await db("songs",{id:eq(id)},"DELETE",undefined,"return=minimal");
    await Promise.allSettled([removeMedia(s.audio),removeMedia(s.cover)]);
  }else if(path[0]==="performance"){
    const f=await req.formData(),id=sid(f.get("song_id")),song=await songExists(id);
    if(!song)throw new HttpError(404,"Choose a song.");if(f.get("rights")!=="on")throw new HttpError(400,"Confirm permission to share your performance.");
    const media=await storeMedia(f.get("audio"),"audio");
    try{await db("performances",{},"POST",{id:crypto.randomUUID(),owner:u.id,song_id:id,title:song.title,caption:str(f.get("caption"),400),media,visibility:f.get("visibility")==="private"?"private":"public",created:created()},"return=minimal");}
    catch(e){await Promise.allSettled([removeMedia(media)]);throw e;}
  }else if(["like","comment","delete-performance"].includes(path[0])){
    const b=await req.json(),id=uuid(b.id),p=await one("performances",{id:eq(id)});
    if(!p)throw new HttpError(404,"Not found.");
    if(path[0]==="delete-performance"){
      if(p.owner!==u.id&&!u.admin)throw new HttpError(403,"Not allowed.");
      await db("performances",{id:eq(id)},"DELETE",undefined,"return=minimal");
      await Promise.allSettled([removeMedia(p.media)]);
    }else{
      if(p.visibility!=="public")throw new HttpError(403,"Private performance.");
      if(path[0]==="like"){
        if(b.active)await db("likes",{on_conflict:"user_id,performance_id"},"POST",{user_id:u.id,performance_id:id},"resolution=ignore-duplicates,return=minimal");
        else await db("likes",{user_id:eq(u.id),performance_id:eq(id)},"DELETE",undefined,"return=minimal");
      }else{const body=str(b.body,500);if(!body)throw new HttpError(400,"Comment required.");await db("comments",{},"POST",{id:crypto.randomUUID(),performance_id:id,owner:u.id,body,created:created()},"return=minimal");}
    }
  }else throw new HttpError(404,"Not found.");
  return json({ok:true});
}
async function dispatch(req:Request){try{return await handle(req)}catch(e){if(e instanceof HttpError)return json({error:e.message},e.status);console.error("SurSathi API request failed",e instanceof Error?e.name:"unknown");return json({error:"Unable to complete the request."},500)}}
export const GET=dispatch;
export const POST=dispatch;
