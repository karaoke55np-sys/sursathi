"use client";
import {useEffect,useState} from "react";
import {AudioLines,ArrowLeft,Eye,EyeOff} from "lucide-react";
type Mode="login"|"register"|"recover"|"reset";
export default function AuthPage(){
  const [mode,setMode]=useState<Mode>("login"),[show,setShow]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
  useEffect(()=>{
    const q=new URLSearchParams(window.location.search);
    if(q.get("mode")==="reset")setMode("reset");
    if(q.get("confirmed")==="1")setMessage("Your email is verified. Sign in to continue.");
    if(q.get("error"))setError("The email link has expired or is invalid. Request a new one.");
    if(window.location.hash)window.history.replaceState(null,"",window.location.pathname+window.location.search);
  },[]);
  function switchMode(m:Mode){setMode(m);setMessage("");setError("");setShow(false);}
  const copy={login:["Welcome back","Sign in to your SurSathi account"],register:["Find your voice","Create your free SurSathi account"],recover:["Reset your password","Send a password reset link to your email"],reset:["Choose a new password","Set a new password for your account"]}[mode];
  return <main className="auth-shell"><div className="auth-art"><a href="/" className="auth-brand"><span className="logo"><AudioLines size={28}/></span> Sur<span>Sathi</span></a><div><h1>Every voice<br/>belongs here.</h1><p>Discover Nepali music. Sing it your way.</p></div></div><section className="auth-form-wrap"><a href="/" className="text-btn"><ArrowLeft size={18}/> Back to music</a><div className="auth-form"><span className="logo"><AudioLines size={26}/></span><h1>{copy[0]}</h1><p>{copy[1]}</p>
  <form key={mode} onSubmit={async e=>{e.preventDefault();setBusy(true);setMessage("");setError("");try{const f=new FormData(e.currentTarget);const path=mode==="reset"?"password":mode;const response=await fetch("/api/"+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.fromEntries(f.entries()))});const result=await response.json();if(!response.ok)throw Error(result.error||"Request failed.");if(result.signedIn){window.location.assign("/");return;}setMessage(result.message||"Done.");if(mode==="reset"||mode==="register")setMode("login");}catch(e){setError(e instanceof Error?e.message:"Unable to connect.");}finally{setBusy(false);}}}>
  {mode==="register"&&<label>Display name<input name="name" required maxLength={80} autoComplete="name" placeholder="Your name"/></label>}
  {mode!=="reset"&&<label>Email address<input name="email" type="email" required maxLength={254} autoComplete="email" placeholder="you@example.com"/></label>}
  {mode!=="recover"&&<label>Password<div className="auth-password"><input name="password" type={show?"text":"password"} autoComplete={mode==="login"?"current-password":"new-password"} minLength={8} maxLength={128} required placeholder="At least 8 characters"/><button type="button" onClick={()=>setShow(v=>!v)} aria-label={show?"Hide password":"Show password"}>{show?<EyeOff size={19}/>:<Eye size={19}/>}</button></div></label>}
  {mode==="login"&&<button type="button" className="text-btn auth-forgot" onClick={()=>switchMode("recover")}>Forgot password?</button>}
  {error&&<p className="auth-error" role="alert">{error}</p>}{message&&<p className="auth-success" role="status">{message}</p>}
  <button className="primary auth-submit" disabled={busy}>{busy?"Please wait…":{login:"Sign in",register:"Create account",recover:"Send reset link",reset:"Update password"}[mode]}</button></form>
  {mode==="login"?<p>New to SurSathi? <button className="text-btn" onClick={()=>switchMode("register")}>Create account</button></p>:<p><button className="text-btn" onClick={()=>switchMode("login")}>Back to sign in</button></p>}
  </div></section></main>;
}
