import { lazy, Suspense, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useParams, useSearchParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { Activity, CalendarClock, ClipboardList, Copy, GitBranch, LayoutGrid, ListChecks, LogOut, Menu, Moon, Plus, Settings, Sun, Layers3, X } from 'lucide-react';
import { Toaster, toast } from 'sonner';
import { api, ApiError, type Account } from './api';
import { Empty, ErrorBox, Loading, Modal, PageTitle } from './components/ui';
import { AutomationHistory, FollowUps } from './operations';
import { OutboundSettings } from './outbound';
import { GmailSettings } from './gmail';
import { AiPreferences, Approvals } from './ai';
import { CaptureFields, LeadDetails, LeadEditor, Leads, Pipeline } from './leads';
const Dashboard = lazy(() => import('./dashboard').then(module => ({ default: module.Dashboard })));
import './styles.css';

const cache = new QueryClient({defaultOptions:{queries:{retry:false,staleTime:10_000}}});
function Brand() {return <div className="brand"><div className="brand-mark"><Layers3 size={21} strokeWidth={2.2}/></div><div>LeadFlow <span>AI</span></div></div>;}
function Auth({register}:{register:boolean}) {
  const login = useMutation({mutationFn:(data:unknown)=>api(register?'/auth/register':'/auth/login','POST',data),
    onSuccess:()=>cache.invalidateQueries({queryKey:['account']})});
  const demo = useMutation({mutationFn:()=>api('/auth/demo','POST'),onSuccess:()=>cache.invalidateQueries({queryKey:['account']})});
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    login.mutate(Object.fromEntries(new FormData(event.currentTarget)));
  }
  return <main className="auth-page"><div className="auth-intro"><Brand/><div className="auth-statement"><p className="auth-display">Every lead.<br/>A clear next step.</p>
      <p>Capture inquiries, qualify opportunities, and keep follow-ups in view.</p></div>
      <div className="auth-path" aria-hidden="true"><span>Capture</span><i/><span>Qualify</span><i/><span>Follow up</span></div></div>
    <section className="auth-form"><div><Brand/><PageTitle title={register?'Create your workspace':'Sign in'} detail={register?'Set up your account and private workspace.':'Access your leads and pipeline.'}/>
      <form className="stack" onSubmit={submit}>
        {register&&<><label>Your name<input name="name" autoComplete="name" required maxLength={100}/></label><label>Workspace name<input name="workspace" autoComplete="organization" required maxLength={100}/></label></>}
        <label>Email address<input name="email" type="email" autoComplete="email" required maxLength={254}/></label>
        <label>Password<input name="password" type="password" autoComplete={register?'new-password':'current-password'} required minLength={10} maxLength={128}/></label>
        {login.error&&<ErrorBox message={login.error.message}/>}
        <button className="button primary" disabled={login.isPending}>{login.isPending?'Please wait…':register?'Create workspace':'Sign in'}</button>
      </form><p className="auth-link">{register?'Already have an account?':'New to LeadFlow AI?'} <Link to={register?'/login':'/register'}>{register?'Sign in':'Create a workspace'}</Link></p>
      {import.meta.env.DEV&&!register&&<div className="stack form-space">
        {demo.error&&<ErrorBox message={demo.error.message}/>}
        <button className="button secondary" disabled={demo.isPending} onClick={()=>demo.mutate()}>{demo.isPending?'Opening demo…':'Explore demo workspace'}</button>
      </div>}
    </div></section></main>;
}
function Capture() {
  const {workspaceId} = useParams();
  const path = '/capture/'+workspaceId;
  const workspace = useQuery({queryKey:['capture',workspaceId],queryFn:()=>api<{name:string}>(path)});
  const submit = useMutation({mutationFn:(body:unknown)=>api(path,'POST',body)});
  return <main className="capture-page"><section className="panel panel-pad"><Brand/>
    {workspace.isPending?<Loading/>:workspace.error?<ErrorBox message={workspace.error.message}/>:submit.isSuccess?
      <Empty title="Inquiry received" detail={'Your message has been submitted to '+workspace.data.name+'.'}/>:
      <><PageTitle title={'Contact '+workspace.data.name} detail="Tell us what you’re looking for and how we can reach you."/>
      <form className="stack" onSubmit={event=>{event.preventDefault();submit.mutate(Object.fromEntries(new FormData(event.currentTarget)));}}>
        <CaptureFields/>{submit.error&&<ErrorBox message={submit.error.message}/>}<button className="button primary" disabled={submit.isPending}>{submit.isPending?'Submitting…':'Submit inquiry'}</button>
      </form></>}
  </section></main>;
}
async function copy(value:string) {
  try {await navigator.clipboard.writeText(value);toast.success('Copied to clipboard');}
  catch {toast.error('Clipboard unavailable. Select and copy the value.');}
}
function Workspace({account}:{account:Account}) {
  const [confirm,setConfirm] = useState(false);
  const token = useMutation({mutationFn:()=>api<{token:string}>('/workspace/ingestion-token','POST'),onSuccess:()=>setConfirm(false)});
  const url = location.origin+'/capture/'+account.workspace._id;
  if (account.workspace.demo) return <PageTitle title="Workspace settings" detail="This demo uses fictional records and prewritten examples. External integrations are disabled."/>;
  return <><PageTitle title="Workspace settings" detail="Manage lead capture and webhook access."/>
    <div className="settings-grid"><section className="panel panel-pad stack"><h2>Public capture form</h2><p className="muted">Share this link so customers can submit inquiries directly to {account.workspace.name}.</p>
      <label>Capture URL<input readOnly value={url}/></label><div className="form-actions start"><button className="button secondary" onClick={()=>void copy(url)}><Copy size={16}/> Copy link</button><Link className="button secondary" to={'/capture/'+account.workspace._id}>Open form</Link></div></section>
      <section className="panel panel-pad stack"><h2>Lead ingestion webhook</h2><p className="muted">Send a JSON POST request with name, email, inquiry and optional company. Use your token as a Bearer credential.</p>
        <label>Webhook URL<input readOnly value={location.origin+'/api/ingest/'+account.workspace._id}/></label>
        {token.data&&<label>New token · copy before leaving<input readOnly value={token.data.token} onFocus={event=>event.target.select()}/></label>}
        <div className="form-actions start"><button className="button secondary" onClick={()=>setConfirm(true)}>Generate token</button>
          {token.data&&<button className="button secondary" onClick={()=>void copy(token.data.token)}><Copy size={16}/> Copy token</button>}</div>
      </section><GmailSettings/><OutboundSettings/><AiPreferences/></div>
    {confirm&&<Modal title="Generate ingestion token?" description="Generating a token revokes the previous token immediately." onClose={()=>setConfirm(false)}>
      {token.error&&<ErrorBox message={token.error.message}/>}<div className="form-actions"><button className="button secondary" onClick={()=>setConfirm(false)}>Cancel</button><button className="button primary" disabled={token.isPending} onClick={()=>token.mutate()}>Generate token</button></div>
    </Modal>}</>;
}
function ApprovalRoute() {
  const [search] = useSearchParams();
  return <Approvals key={search.get('status')??''} initialStatus={search.get('status')}/>;
}
const links = [{to:'/',label:'Overview',icon:LayoutGrid},{to:'/leads',label:'Leads',icon:ClipboardList},{to:'/pipeline',label:'Pipeline',icon:GitBranch},{to:'/approvals',label:'Approvals',icon:ListChecks},{to:'/follow-ups',label:'Follow-ups',icon:CalendarClock},{to:'/automation',label:'Automation history',icon:Activity},{to:'/settings',label:'Workspace settings',icon:Settings}];
function Shell({account,dark,toggle}:{account:Account;dark:boolean;toggle:()=>void}) {
  const [adding,setAdding] = useState(false);
  const [menu,setMenu] = useState(false);
  const signOut = useMutation({mutationFn:()=>api('/auth/logout','POST'),onSuccess:()=>{
    cache.removeQueries({predicate:query=>query.queryKey[0]!=='account'});
    cache.setQueryData(['account'],null);
  },onError:error=>toast.error(error.message)});
  const add = ()=>setAdding(true);
  return <div className="shell">
    <a className="skip-link" href="#main-content">Skip navigation</a>
    <header className="app-header">
      <div className="header-inner">
        <Link to="/" className="brand-home" aria-label="LeadFlow AI overview"><Brand/></Link>
        <div className="header-workspace"><span aria-hidden="true">/</span><strong>{account.workspace.name}</strong></div>
        <div className="header-controls">
          <button className="icon-button theme-toggle" aria-label={dark?'Use light theme':'Use dark theme'} onClick={toggle}>
            {dark?<Sun size={18}/>:<Moon size={18}/>}
          </button>
          <button className="icon-button profile-button" aria-label="Sign out" title={'Sign out · '+account.name}
            disabled={signOut.isPending} onClick={()=>signOut.mutate()}><LogOut size={18}/></button>
          <button className="button primary header-add" onClick={add}><Plus size={17}/> Add lead</button>
          <button className="icon-button mobile-toggle" aria-label={menu?'Close navigation':'Open navigation'}
            aria-controls="workspace-navigation" aria-expanded={menu} onClick={()=>setMenu(!menu)}>
            {menu?<X size={22}/>:<Menu size={22}/>}
          </button>
        </div>
      </div>
      <nav id="workspace-navigation" className={'workspace-nav '+(menu?'mobile-open':'')} aria-label="Workspace navigation">
        <div className="nav-inner">{links.map(({to,label,icon:Icon})=><NavLink key={to} end={to==='/'} to={to}
          onClick={()=>setMenu(false)}><Icon size={16} aria-hidden="true"/>{label}</NavLink>)}
          <button className="mobile-signout" disabled={signOut.isPending} onClick={()=>signOut.mutate()}>
            <LogOut size={16} aria-hidden="true"/> Sign out
          </button>
        </div>
      </nav>
    </header>
    <div className="app-main">
      <main className="content" id="main-content">
      {account.workspace.demo&&<p className="demo-label">Demo workspace · Fictional data</p>}
      <Routes><Route index element={<Suspense fallback={<Loading/>}><Dashboard onAdd={add}/></Suspense>}/><Route path="leads" element={<Leads onAdd={add}/>}/><Route path="leads/:id" element={<LeadDetails/>}/><Route path="pipeline" element={<Pipeline/>}/><Route path="approvals" element={<ApprovalRoute/>}/><Route path="follow-ups" element={<FollowUps/>}/><Route path="automation" element={<AutomationHistory/>}/><Route path="settings" element={<Workspace account={account}/>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes></main>
    </div>
    {adding&&<LeadEditor onClose={()=>setAdding(false)}/>}
  </div>;
}
function Session({dark,toggle}:{dark:boolean;toggle:()=>void}) {
  const account = useQuery({queryKey:['account'],queryFn:async()=>{
    try {return await api<Account>('/auth/me');} catch(error) {if (error instanceof ApiError&&error.status===401) return null;throw error;}
  }});
  if (account.isPending) return <main className="capture-page"><Loading/></main>;
  if (account.error) return <main className="capture-page"><section className="panel panel-pad stack"><Brand/><ErrorBox message={account.error.message}/><button className="button secondary" onClick={()=>void account.refetch()}>Try again</button></section></main>;
  return <Routes>
    <Route path="/login" element={account.data?<Navigate to="/" replace/>:<Auth key="login" register={false}/>}/>
    <Route path="/register" element={account.data?<Navigate to="/" replace/>:<Auth key="register" register/>}/>
    <Route path="*" element={account.data?<Shell account={account.data} dark={dark} toggle={toggle}/>:<Navigate to="/login" replace/>}/>
  </Routes>;
}
function App() {
  const [dark,setDark] = useState(()=>localStorage.getItem('leadflow-theme')==='dark');
  document.documentElement.dataset.theme = dark?'dark':'light';
  function toggle() {localStorage.setItem('leadflow-theme',dark?'light':'dark');setDark(!dark);}
  return <QueryClientProvider client={cache}><BrowserRouter><Routes><Route path="/capture/:workspaceId" element={<Capture/>}/>
    <Route path="*" element={<Session dark={dark} toggle={toggle}/>}/></Routes><Toaster theme={dark?'dark':'light'} richColors/></BrowserRouter></QueryClientProvider>;
}
createRoot(document.getElementById('root')!).render(<App/>);
