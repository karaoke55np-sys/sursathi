import {test} from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {setTimeout as delay} from "node:timers/promises";

const adminId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const memberId="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const tables={profiles:[],admins:[{user_id:adminId}],songs:[],performances:[],favorites:[],likes:[],comments:[]};
const media=new Map();
function match(row,params){
  for(const [k,v] of params){
    if(["select","limit","offset","order","on_conflict"].includes(k))continue;
    if(k==="or"){if(!v.slice(1,-1).split(",").some(x=>{let i=x.indexOf(".eq.");return String(row[x.slice(0,i)])===x.slice(i+4)}))return false;}
    else if(v.startsWith("eq.")&&String(row[k])!==v.slice(3))return false;
    else if(v.startsWith("in.")&&!v.slice(4,-1).split(",").includes(String(row[k])))return false;
  }
  return true;
}
const mock=http.createServer(async(req,res)=>{
  let bytes=[];for await(const x of req)bytes.push(x);const raw=Buffer.concat(bytes);
  const url=new URL(req.url,"http://localhost"), path=url.pathname.split("/").filter(Boolean);
  const send=(status,data)=>{res.statusCode=status;if(data!==undefined){res.setHeader("Content-Type","application/json");res.end(JSON.stringify(data));}else res.end();};
  if(path[0]==="auth"){
    if(path[2]==="token"){const b=JSON.parse(raw||"{}"),who=b.email?.startsWith("admin")?"admin":"member";return send(200,{access_token:who,refresh_token:who,expires_in:3600});}
    if(path[2]==="user"){const token=req.headers.authorization?.split(" ")[1];if(!["admin","member"].includes(token))return send(401,{message:"bad token"});return send(200,{id:token==="admin"?adminId:memberId,email:token+"@example.org",email_confirmed_at:"2026-01-01",user_metadata:{name:token}});}
    if(path[2]==="logout")return send(204);
  }
  if(path[0]==="rest"){
    assert.equal(req.headers.apikey,"test-service");
    const table=path[2],rows=tables[table];if(!rows)return send(404,{});
    const filtered=rows.filter(r=>match(r,url.searchParams));
    if(req.method==="GET"){
      let out=filtered.slice(Number(url.searchParams.get("offset")||0),Number(url.searchParams.get("offset")||0)+Number(url.searchParams.get("limit")||1000));
      if(table==="performances"&&url.searchParams.get("select")?.includes("profiles"))out=out.map(r=>({...r,profiles:tables.profiles.find(p=>p.id===r.owner),likes:tables.likes.filter(l=>l.performance_id===r.id)}));
      if(table==="comments")out=out.map(r=>({...r,profiles:tables.profiles.find(p=>p.id===r.owner)}));
      return send(200,out);
    }
    if(req.method==="POST"){
      const data=JSON.parse(raw.toString()), keys=(url.searchParams.get("on_conflict")||"id").split(",");
      if(!rows.find(r=>keys.every(k=>r[k]===data[k])))rows.push(data);
      return send(201);
    }
    if(req.method==="PATCH"){filtered.forEach(r=>Object.assign(r,JSON.parse(raw.toString())));return send(204);}
    if(req.method==="DELETE"){for(const row of filtered)rows.splice(rows.indexOf(row),1);return send(204);}
  }
  if(path[0]==="storage"){
    assert.equal(req.headers.apikey,"test-service");
    if(req.method==="POST"){media.set(path.at(-1),{raw,type:req.headers["content-type"]});return send(200,{Key:path.at(-1)});}
    if(req.method==="GET"){const m=media.get(path.at(-1));if(!m)return send(404,{});res.setHeader("Content-Type",m.type);res.end(m.raw);return;}
    if(req.method==="DELETE"){for(const k of JSON.parse(raw.toString()).prefixes)media.delete(k);return send(200,[]);}
  }
  return send(404,{});
});
test("Production server: mocked Supabase authorization, publishing and media",async()=>{
  mock.listen(0,"127.0.0.1");await once(mock,"listening");
  const port=mock.address().port;const appPort=3127,origin="http://127.0.0.1:"+appPort;
  const app=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(appPort)],{env:{...process.env,APP_URL:origin,SUPABASE_URL:"http://127.0.0.1:"+port,SUPABASE_ANON_KEY:"test-anon",SUPABASE_SERVICE_ROLE_KEY:"test-service"},stdio:["ignore","pipe","pipe"]});
  let log="";app.stdout.on("data",x=>log+=x);app.stderr.on("data",x=>log+=x);
  const req=async(path,method="GET",body,cookies="",override={})=>{
    const headers={...(method==="POST"?{Origin:origin}:{}),...(cookies?{Cookie:cookies}:{}),...(!(body instanceof FormData)&&body!==undefined?{"Content-Type":"application/json"}:{}),...override};
    return await fetch(origin+path,{method,headers,...(body!==undefined?{body:body instanceof FormData?body:JSON.stringify(body)}:{})});
  };
  async function login(email){let r=await req("/api/login","POST",{email,password:"test-password"});assert.equal(r.status,200);return r.headers.getSetCookie().map(x=>x.split(";")[0]).join("; ");}
  try{
    let ready=false;for(let j=0;j<100;j++){try{if((await req("/api/health")).ok){ready=true;break;}}catch{}await delay(150);}
    assert.ok(ready,log);
    assert.equal((await req("/")).status,200);
    assert.equal((await req("/auth")).status,200);
    let r=await req("/api/data");assert.equal(r.status,200);assert.equal((await r.json()).songs.length,4);
    assert.equal((await req("/api/favorite","POST",{id:"demo-1",active:true})).status,401);
    assert.equal((await req("/api/login","POST",{email:"admin@example.org",password:"test-password"},"",{Origin:"https://evil.example"})).status,403);
    const member=await login("member@example.org"),admin=await login("admin@example.org");
    let data=await (await req("/api/data","GET",undefined,member)).json();assert.equal(data.user.admin,false);
    assert.equal((await req("/api/setup","POST",{},member)).status,404);
    assert.equal((await req("/api/song","POST",new FormData(),member)).status,403);
    assert.equal((await req("/api/favorite","POST",{id:"demo-1",active:true},member)).status,200);
    const song=new FormData();for(const [k,v] of Object.entries({title:"Test track",nepali:"परीक्षण",artist:"Test",genre:"Folk",lyrics:"[00:00] परीक्षण",rights:"on",duration:"1"}))song.set(k,v);
    song.set("audio",new Blob([new Uint8Array([0,1,2])],{type:"audio/wav"}),"test.wav");
    assert.equal((await req("/api/song","POST",song,admin)).status,200);
    data=await (await req("/api/data","GET",undefined,admin)).json();assert.equal(data.user.admin,true);assert.equal(data.songs.length,5);
    assert.equal((await req(data.songs[0].audio)).status,200);
    const recording=new FormData();recording.set("song_id","demo-1");recording.set("rights","on");recording.set("visibility","private");recording.set("audio",new Blob(["test"],{type:"audio/webm"}),"test.webm");
    assert.equal((await req("/api/performance","POST",recording,member)).status,200);
    data=await (await req("/api/data","GET",undefined,member)).json();assert.equal(data.posts.length,1);assert.ok(data.favorites.includes("demo-1"));
    const p=data.posts[0];assert.equal((await req(p.media)).status,404);assert.equal((await req(p.media,"GET",undefined,member)).status,200);
    assert.equal((await req("/api/like","POST",{id:p.id,active:true},member)).status,403);
    assert.equal((await req("/api/delete-performance","POST",{id:p.id},member)).status,200);
    assert.equal((await req(p.media,"GET",undefined,member)).status,404);
    assert.equal((await req("/api/profile","POST",{name:"Singer B",bio:"Karaoke"},member)).status,200);
    const publicRecording=new FormData();publicRecording.set("song_id","demo-1");publicRecording.set("rights","on");publicRecording.set("visibility","public");publicRecording.set("audio",new Blob(["fixture"],{type:"audio/webm"}),"test.webm");
    assert.equal((await req("/api/performance","POST",publicRecording,member)).status,200);
    const publicPost=(await (await req("/api/data")).json()).posts[0];
    assert.equal(publicPost.name,"Singer B");
    assert.equal((await req(publicPost.media)).status,200);
    assert.equal((await req("/api/like","POST",{id:publicPost.id,active:true},admin)).status,200);
    assert.equal((await req("/api/comment","POST",{id:publicPost.id,body:"Well sung"},admin)).status,200);
    const community=await (await req("/api/data","GET",undefined,admin)).json();
    assert.equal(community.posts[0].likes,1);assert.equal(community.posts[0].liked,true);
    assert.equal(community.comments[0].body,"Well sung");
    const newSong=community.songs[0];
    assert.equal((await req("/api/delete-song","POST",{id:newSong.id},member)).status,403);
    assert.equal((await req("/api/delete-song","POST",{id:newSong.id},admin)).status,200);
    assert.equal((await req(newSong.audio)).status,404);
    const signout=await req("/api/logout","POST",{},admin);
    assert.equal(signout.status,200);assert.ok(signout.headers.getSetCookie().every(c=>c.includes("Max-Age=0")));

  } finally {app.kill();mock.close();await once(app,"exit").catch(()=>{});}
});
