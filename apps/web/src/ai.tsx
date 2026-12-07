import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Mail, Sparkles } from 'lucide-react';
import type { ApprovalItem, Draft, Preferences } from '../../../packages/shared/ai';
import type { Lead } from '../../../packages/shared/index';
import { GmailDelivery } from './gmail';
import { api } from './api';
import { Empty, ErrorBox, Loading, Modal, PageTitle } from './components/ui';
import { useLeadChange } from './useLeadChange';

type AiSettings = {preferences:Preferences;configured:boolean;demo?:boolean;model:string};
const getSettings = () => api<AiSettings>('/ai/settings');
const settingsKey = ['ai-settings'];
const criteria = ['fit','intent','urgency','budget'] as const;
const criterionLabels = {fit:'Service fit',intent:'Purchase intent',urgency:'Urgency',budget:'Budget readiness'};

export function AiPreferences() {
  const query = useQuery({queryKey:settingsKey,queryFn:getSettings});
  if (query.isPending) return <Loading/>;
  if (query.error) return <ErrorBox message={query.error.message}/>;
  return <PreferencesForm settings={query.data}/>;
}
function PreferencesForm({settings}:{settings:AiSettings}) {
  const cache = useQueryClient();
  const [value,setValue] = useState(settings.preferences);
  const save = useMutation({mutationFn:(input:Preferences)=>api<Preferences>('/ai/settings','PUT',input),
    onSuccess:preferences=>{
      cache.setQueryData<AiSettings>(settingsKey,current=>current&&{...current,preferences});
      toast.success('AI preferences saved');
    }});
  const total = Object.values(value.weights).reduce((sum,weight)=>sum+weight,0);
  function submit(event:FormEvent<HTMLFormElement>) {event.preventDefault();save.mutate(value);}
  return <section className="panel panel-pad stack"><div className="panel-title"><div><h2>AI preferences</h2>
    <p>{settings.configured?'API key configured · '+settings.model:'Gemini needs a server-side API key.'}</p></div><Sparkles size={19}/></div>
    <form className="stack" onSubmit={submit}>
      <label className="flex items-center gap-2">
        <input className="!w-4 !min-h-0" type="checkbox" checked={value.autoQualify??false}
          onChange={event=>setValue({...value,autoQualify:event.target.checked})}/>
        Automatically qualify new form and webhook leads
      </label>
      <p className="muted">When enabled, new inquiries from these sources are sent to Gemini for scoring.</p>
      <label>Services your business offers<textarea value={value.services} maxLength={1000} rows={3} onChange={event=>setValue({...value,services:event.target.value})}/></label>
      <div className="form-pair"><label>Email tone<select value={value.tone} onChange={event=>setValue({...value,tone:event.target.value as Preferences['tone']})}>
        <option>Consultative</option><option>Concise</option><option>Friendly</option></select></label>
        <label>Email signature<input value={value.signature} maxLength={160} onChange={event=>setValue({...value,signature:event.target.value})}/></label></div>
      <fieldset className="stack"><legend>Scoring weights</legend><p className="muted">Weights determine how much each factor contributes. Total {total} of 100.</p>
        <div className="form-pair">{criteria.map(key=><label key={key}>{criterionLabels[key]}<input type="number" required min={0} max={100}
          value={value.weights[key]} onChange={event=>setValue({...value,weights:{...value.weights,[key]:Number(event.target.value)}})}/></label>)}</div></fieldset>
      {save.error&&<ErrorBox message={save.error.message}/>}
      <div><button className="button primary" disabled={total!==100||save.isPending}>Save preferences</button></div>
    </form>
  </section>;
}

export function LeadAi({lead}:{lead:Lead}) {
  const query = useQuery({queryKey:settingsKey,queryFn:getSettings});
  const [overriding,setOverriding] = useState(false);
  const job = lead.qualificationJob;
  const busy = job?.status==='Queued'||job?.status==='Running';
  const qualification = lead.qualification;
  const draft = lead.draft;
  const path = '/ai/leads/'+lead._id;
  const qualify = useLeadChange(()=>api(path+'/qualify','POST'),'Qualification saved');
  const generate = useLeadChange(()=>api(path+'/draft','POST',{revision:null}),'Draft ready for review');
  const resultFields = qualification ? [
    ['Customer',qualification.customerName],['Company',qualification.company],['Email',qualification.email],['Phone',qualification.phone],
    ['Service',qualification.service],['Budget',qualification.budget],['Urgency',qualification.urgency],
    ['Timeline',qualification.timeline],['Intent',qualification.intent],
  ] : [];
  return <section className="panel panel-pad stack">
    <div className="panel-title"><div><h2>AI qualification</h2><p>Assess fit, intent, urgency, and budget using your workspace rubric.</p></div><Sparkles size={19}/></div>
    {query.error&&<ErrorBox message={query.error.message}/>}
    {query.data?.demo?<p className="muted">This demo uses seeded AI results.</p>:query.data?.configured===false&&
      <p className="muted">Set GEMINI_API_KEY on the API server to enable AI actions.</p>}
    {job&&<p role="status" className="muted">Automatic qualification · {job.status}{job.message&&' · '+job.message}</p>}
    {qualification&&<>
      <div className="ai-score"><strong>{lead.scoreOverride?.score??qualification.score}<small> / 100</small></strong><span className="pill">{lead.classification}</span></div>
      {lead.scoreOverride&&<p className="muted">Manual override · Gemini scored {qualification.score}. {lead.scoreOverride.reason}</p>}
      <p className="inquiry">{qualification.summary}</p>
      <dl className="lead-meta">{resultFields.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value??'Unknown'}</dd></div>)}</dl>
      <dl className="stack"><div><dt><strong>Score explanation</strong></dt><dd className="inquiry">{qualification.explanation}</dd></div>
        <div><dt><strong>Suggested next step</strong></dt><dd className="inquiry">{qualification.nextAction}</dd></div></dl>
      <div className="ai-ratings">{criteria.map(key=><span className="quiet-tag" key={key}>{criterionLabels[key]} {qualification.ratings[key]}/100</span>)}</div>
    </>}
    <div className="form-actions start"><button className="button secondary" disabled={!query.data?.configured||qualify.isPending||busy}
      onClick={()=>qualify.mutate()}>{qualify.isPending?'Analyzing…':qualification?'Run qualification again':'Qualify lead'}</button>
      {qualification&&<button className="button secondary" onClick={()=>setOverriding(true)}>Override score</button>}</div>
    <div className="event"><h2>Email draft</h2>
      {draft?<p><Link className="review-link" to={'/approvals?status='+draft.status}>{draft.status} · Open approval center</Link></p>:
        <div className="form-actions start"><button className="button secondary" disabled={!query.data?.configured||generate.isPending}
          onClick={()=>generate.mutate()}><Mail size={16}/>{generate.isPending?'Drafting…':'Generate email draft'}</button></div>}</div>
    {overriding&&<Override lead={lead} onClose={()=>setOverriding(false)}/>}
  </section>;
}
function Override({lead,onClose}:{lead:Lead;onClose:()=>void}) {
  const update = useLeadChange((input:{score:number|null;reason?:string})=>api('/ai/leads/'+lead._id+'/score','PUT',input),
    'Qualification score updated',onClose);
  return <Modal title="Override qualification score" description="The new score sets classification. Gemini’s original analysis remains available on this lead." onClose={onClose}>
    <form className="stack form-space" onSubmit={event=>{
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      update.mutate({score:Number(values.get('score')),reason:String(values.get('reason'))});
    }}>
      <label>Score<input name="score" type="number" min={0} max={100} required defaultValue={lead.scoreOverride?.score??lead.qualification?.score}/></label>
      <label>Reason<textarea name="reason" required maxLength={500} defaultValue={lead.scoreOverride?.reason}/></label>
      {update.error&&<ErrorBox message={update.error.message}/>}
      <div className="form-actions">
        {lead.scoreOverride&&<button type="button" className="button secondary" disabled={update.isPending} onClick={()=>update.mutate({score:null})}>Restore Gemini score</button>}
        <button className="button primary" disabled={update.isPending}>Save override</button>
      </div>
    </form>
  </Modal>;
}

const statuses = ['Pending','Approved','Rejected'] as const;
type ApprovalList = {items:ApprovalItem[];total:number;page:number;limit:number};
export function Approvals({initialStatus}:{initialStatus:string|null}) {
  const [status,setStatus] = useState<Draft['status']>(statuses.find(value=>value===initialStatus)??'Pending');
  const [page,setPage] = useState(1);
  const [selected,setSelected] = useState<ApprovalItem|null>(null);
  const list = useQuery({queryKey:['leads','approvals',status,page],queryFn:()=>api<ApprovalList>('/ai/approvals?status='+status+'&page='+page)});
  return <><PageTitle title="Approval center" detail="Review and edit email drafts before approving them."/>
    <section className="panel">
      <div className="filters" role="group" aria-label="Draft status">{statuses.map(value=><button key={value} type="button"
        className={'button '+(value===status?'primary':'secondary')} aria-pressed={value===status} onClick={()=>{setStatus(value);setPage(1);}}>{value}</button>)}</div>
      {list.isPending?<Loading/>:list.error?<ErrorBox message={list.error.message}/>:list.data.items.length?
        <div className="table-scroll"><table><thead><tr><th>Lead</th><th>Subject</th><th>Recipient</th><th>Action</th></tr></thead><tbody>
          {list.data.items.map(item=><tr key={item._id}><td><Link className="review-link" to={'/leads/'+item._id}>{item.name}</Link></td>
            <td className="draft-subject">{item.draft.subject}</td><td>{item.draft.recipient}{item.draft.delivery&&<small className="block">{item.draft.delivery.status}</small>}</td>
            <td><button className="button secondary" onClick={()=>setSelected(item)}>Review</button></td></tr>)}</tbody></table></div>:
        <Empty title={'No '+status.toLowerCase()+' drafts'} detail={status==='Pending'?'Generate an email draft from a lead to review it here.':'Drafts with this decision will appear here.'}/>}
      {list.data&&(page>1||list.data.total>list.data.limit)&&<div className="pagination"><span>Page {page}</span><div>
        <button className="button secondary" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button>
        <button className="button secondary" disabled={page*list.data.limit>=list.data.total} onClick={()=>setPage(page+1)}>Next</button>
      </div></div>}
    </section>{selected&&<Review item={selected} onClose={()=>setSelected(null)}/>}</>;
}
function Review({item,onClose}:{item:ApprovalItem;onClose:()=>void}) {
  type Command = {action:'edit'|'approve'|'reject'|'regenerate';subject?:string;body?:string};
  const draft = item.draft;
  const [subject,setSubject] = useState(draft.subject);
  const [body,setBody] = useState(draft.body);
  const [confirmRegenerate,setConfirmRegenerate] = useState(false);
  const settings = useQuery({queryKey:settingsKey,queryFn:getSettings});
  const path = '/ai/leads/'+item._id+'/draft';
  const change = useLeadChange((command:Command)=>command.action==='regenerate'
    ? api(path,'POST',{revision:draft.revision}) : api(path,'PATCH',{...command,revision:draft.revision}),'Draft updated',onClose);
  const editable = draft.status==='Pending';
  const valid = subject.trim().length>0&&body.trim().length>0;
  function review(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const button = (event.nativeEvent as SubmitEvent).submitter;
    change.mutate({action:button?.getAttribute('value')==='approve'?'approve':'edit',subject,body});
  }
  return <Modal title={'Draft for '+item.name} description={draft.status+' · '+draft.recipient} onClose={onClose}>
    <form className="stack form-space" onSubmit={review}>
      <label>Subject<input value={subject} maxLength={180} required readOnly={!editable} onChange={event=>setSubject(event.target.value)}/></label>
      <label>Message<textarea value={body} maxLength={6000} rows={9} required readOnly={!editable} onChange={event=>setBody(event.target.value)}/></label>
      {change.error&&<ErrorBox message={change.error.message}/>}
      {editable&&<p className="muted">Approval records your decision. Email delivery is a separate step.</p>}
      {confirmRegenerate&&<p role="status">Regenerating replaces the current draft and any unsaved edits.</p>}
      <div className="form-actions start">
        {draft.status!=='Approved'&&<button className="button secondary" type="button" disabled={!settings.data?.configured||change.isPending}
          onClick={()=>confirmRegenerate?change.mutate({action:'regenerate'}):setConfirmRegenerate(true)}>
          {confirmRegenerate?'Replace draft':'Regenerate'}</button>}
        {editable&&<><button className="button danger" type="button" disabled={change.isPending} onClick={()=>change.mutate({action:'reject'})}>Reject</button>
          <button className="button secondary" type="submit" value="edit" disabled={!valid||change.isPending}>Save edits</button>
          <button className="button primary" type="submit" value="approve" disabled={!valid||change.isPending}>Approve draft</button></>}
      </div>
    </form>
    {draft.status==='Approved'&&<GmailDelivery item={item} onClose={onClose}/>}
  </Modal>;
}
