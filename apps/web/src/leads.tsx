import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Ellipsis, GripVertical, Plus, Search, Trash2 } from 'lucide-react';
import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import type { Lead, LeadInput } from '../../../packages/shared/index';
import { sources, stages } from '../../../packages/shared/options';
import { useLeadChange } from './useLeadChange';
import { LeadAi } from './ai';
import { api } from './api';
import { Empty, ErrorBox, Loading, Modal, PageTitle } from './components/ui';

export type LeadList = {items:Lead[];total:number;page:number;limit:number};
export function date(value:string) {
  return new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'}).format(new Date(value));
}
export function initials(value:string) {
  return value.trim().split(/\s+/).slice(0,2).map(word=>word.charAt(0).toUpperCase()).join('');
}
export const statusClass = (status:string) => status.toLowerCase();
export function CaptureFields({lead}:{lead?:Lead}) {
  return <>
    <div className="form-pair"><label>Full name<input name="name" required maxLength={120} defaultValue={lead?.name}/></label>
    <label>Email<input name="email" type="email" required maxLength={254} defaultValue={lead?.email}/></label></div>
    <label>Company<input name="company" maxLength={120} defaultValue={lead?.company}/></label>
    <label>Inquiry<textarea name="inquiry" required maxLength={4000} rows={4} defaultValue={lead?.inquiry}/></label>
  </>;
}
export function LeadEditor({lead,onClose}:{lead?:Lead;onClose:()=>void}) {
  const save = useLeadChange((body:LeadInput)=>api(lead?'/leads/'+lead._id:'/leads',lead?'PATCH':'POST',body),
    lead?'Lead updated':'Lead added',onClose);
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const followUp = String(form.get('followUp'));
    const {classification,...rest} = Object.fromEntries(form);
    save.mutate({...rest,followUp:followUp?new Date(followUp).toISOString():null,
      ...(!lead?.qualification&&{classification:classification||null})} as LeadInput);
  }
  const localTime = lead?.followUp ? new Date(new Date(lead.followUp).getTime()-new Date(lead.followUp).getTimezoneOffset()*60000).toISOString().slice(0,16):'';
  return <Modal title={lead?'Edit lead':'Add lead'} description="Manage contact details and the next step for this inquiry." onClose={onClose}>
    <form className="stack form-space" onSubmit={submit}>
      <CaptureFields lead={lead}/>
      <div className="form-pair"><label>Source<select name="source" defaultValue={lead?.source}>{sources.map(value=><option key={value}>{value}</option>)}</select></label>
      <label>Pipeline stage<select name="status" defaultValue={lead?.status}>{stages.map(value=><option key={value}>{value}</option>)}</select></label></div>
      <div className="form-pair">{!lead?.qualification&&<label>Classification<select name="classification" defaultValue={lead?.classification??''}><option value="">Unclassified</option><option>Hot</option><option>Warm</option><option>Cold</option></select></label>}
      <label>Follow-up<input name="followUp" type="datetime-local" defaultValue={localTime}/></label></div>
      {save.error&&<ErrorBox message={save.error.message}/>}
      <div className="form-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={save.isPending}>{save.isPending?'Saving…':'Save lead'}</button></div>
    </form>
  </Modal>;
}
export function LeadTable({items}:{items:Lead[]}) {
  return <div className="table-scroll"><table><thead><tr><th>Lead</th><th>Company</th><th>Status</th><th>Source</th><th>Added</th><th><span className="sr-only">Details</span></th></tr></thead>
    <tbody>{items.map(lead=><tr key={lead._id}><td><Link className="lead-link" to={'/leads/'+lead._id}><span className="avatar">{initials(lead.name)}</span><span><strong>{lead.name}</strong><small>{lead.email}</small></span></Link></td>
      <td>{lead.company||'—'}</td><td><span className={'pill '+statusClass(lead.status)}>{lead.status}</span></td><td>{lead.source}</td><td>{date(lead.createdAt)}</td>
      <td><Link className="icon-button" to={'/leads/'+lead._id} aria-label={'View '+lead.name}><Ellipsis size={19}/></Link></td></tr>)}</tbody></table></div>;
}
export function Leads({onAdd}:{onAdd:()=>void}) {
  const [filters,setFilters] = useState({q:'',status:'',source:'',sort:'newest',page:1});
  function filter(name:string,value:string) {setFilters(old=>({...old,[name]:value,page:1}));}
  const params = new URLSearchParams(Object.entries(filters).filter(([,value])=>value!=='').map(([key,value])=>[key,String(value)]));
  const leads = useQuery({queryKey:['leads','list',params.toString()],queryFn:()=>api<LeadList>('/leads?'+params)});
  const list = leads.data;
  return <><PageTitle title="Leads" detail="Search your contacts and manage incoming opportunities."/>
    <section className="panel">
      <div className="filters"><label className="search"><Search size={17}/><input aria-label="Search leads" placeholder="Search names, emails, companies" value={filters.q} onChange={event=>filter('q',event.target.value)}/></label>
        <select aria-label="Pipeline stage" value={filters.status} onChange={event=>filter('status',event.target.value)}><option value="">All stages</option>{stages.map(value=><option key={value}>{value}</option>)}</select>
        <select aria-label="Lead source" value={filters.source} onChange={event=>filter('source',event.target.value)}><option value="">All sources</option>{sources.map(value=><option key={value}>{value}</option>)}</select>
        <select aria-label="Sort leads" value={filters.sort} onChange={event=>filter('sort',event.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Name</option></select></div>
      {leads.isPending?<Loading/>:leads.error?<ErrorBox message={leads.error.message}/>:list?.items.length?<LeadTable items={list.items}/>:<Empty title="No matching leads" detail="Adjust the filters or add a lead to your workspace."><button className="button secondary" onClick={onAdd}><Plus size={16}/> Add lead</button></Empty>}
      {list&&<div className="pagination"><span>{list.total} {list.total===1?'lead':'leads'}</span><div>
        <button className="button secondary" disabled={filters.page===1} onClick={()=>setFilters({...filters,page:filters.page-1})}>Previous</button>
        <span>Page {filters.page}</span><button className="button secondary" disabled={filters.page*list.limit>=list.total} onClick={()=>setFilters({...filters,page:filters.page+1})}>Next</button></div></div>}
    </section></>;
}
export function LeadDetails() {
  const {id} = useParams();
  const [editing,setEditing] = useState(false);
  const [deleting,setDeleting] = useState(false);
  const [note,setNote] = useState('');
  const navigate = useNavigate();
  const lead = useQuery({queryKey:['leads','detail',id],queryFn:()=>api<Lead>('/leads/'+id),refetchInterval:query=>{
    const status = query.state.data?.qualificationJob?.status;
    return status==='Queued'||status==='Running'?3000:false;
  }});
  const addNote = useLeadChange((text:string)=>api('/leads/'+id+'/notes','POST',{text}),'Note added',()=>setNote(''));
  const deletion = useLeadChange(()=>api('/leads/'+id,'DELETE'),'Lead deleted',()=>navigate('/leads'));
  if (lead.isPending) return <Loading/>;
  if (lead.error) return <ErrorBox message={lead.error.message}/>;
  const data = lead.data;
  return <><Link className="text-link" to="/leads">All leads</Link><PageTitle title={data.name} detail={[data.company,data.email].filter(Boolean).join(' · ')}/>
    <div className="details-grid"><section className="panel panel-pad stack"><div className="panel-title"><h2>Inquiry</h2><button className="button secondary" onClick={()=>setEditing(true)}>Edit lead</button></div>
      <p className="inquiry">{data.inquiry}</p><dl className="lead-meta"><div><dt>Stage</dt><dd><span className={'pill '+statusClass(data.status)}>{data.status}</span></dd></div>
        <div><dt>Source</dt><dd>{data.source}</dd></div><div><dt>Classification</dt><dd>{data.classification??'Unclassified'}</dd></div>
        <div><dt>Follow-up</dt><dd>{data.followUp?new Date(data.followUp).toLocaleString():'Unscheduled'}</dd></div></dl>
      <h2>Notes</h2>{data.notes.length===0&&<p className="muted">No notes yet.</p>}
      {[...data.notes].reverse().map((item,index)=><div className="event" key={index}><p className="inquiry">{item.text}</p><small>{new Date(item.at).toLocaleString()}</small></div>)}
      <form className="stack" onSubmit={event=>{event.preventDefault();addNote.mutate(note);}}><label>New note<textarea value={note} onChange={event=>setNote(event.target.value)} required maxLength={2000} rows={3}/></label>
        <div><button className="button primary" disabled={addNote.isPending}>Add note</button></div></form></section>
    <section className="panel panel-pad stack"><h2>Activity</h2>{[...data.activity].reverse().map((item,index)=><div className="event" key={index}>{item.text}<small>{new Date(item.at).toLocaleString()}</small></div>)}
      <div><button className="button danger" onClick={()=>setDeleting(true)}><Trash2 size={15}/> Delete lead</button></div></section></div>
    <div className="lead-ai-section"><LeadAi lead={data}/></div>
    {editing&&<LeadEditor lead={data} onClose={()=>setEditing(false)}/>}
    {deleting&&<Modal title="Delete lead?" description="This permanently removes the lead, its notes, and its activity history." onClose={()=>setDeleting(false)}>
      <div className="form-actions"><button className="button secondary" onClick={()=>setDeleting(false)}>Cancel</button><button className="button danger" disabled={deletion.isPending} onClick={()=>deletion.mutate()}>Delete lead</button></div>
    </Modal>}</>;
}
function PipelineCard({lead,onMove}:{lead:Lead;onMove:(id:string,status:Lead['status'])=>void}) {
  const drag = useDraggable({id:lead._id,data:{status:lead.status}});
  return <article className="pipeline-card" ref={drag.setNodeRef} style={drag.transform?{transform:'translate3d('+drag.transform.x+'px,'+drag.transform.y+'px,0)',zIndex:4}:undefined}>
    <div className="panel-title"><Link to={'/leads/'+lead._id}><strong>{lead.name}</strong></Link>
      <button type="button" className="icon-button grab" aria-label={'Drag '+lead.name} {...drag.attributes} {...drag.listeners}><GripVertical size={16}/></button></div>
    <p>{lead.company||lead.email}</p><select aria-label={'Move '+lead.name} value={lead.status} onChange={event=>onMove(lead._id,event.target.value as Lead['status'])}>
      {stages.map(stage=><option key={stage}>{stage}</option>)}</select></article>;
}
function PipelineColumn({stage,onMove}:{stage:Lead['status'];onMove:(id:string,status:Lead['status'])=>void}) {
  const [page,setPage] = useState(1);
  const query = useQuery({queryKey:['leads','pipeline',stage,page],queryFn:()=>api<LeadList>('/leads?status='+stage+'&page='+page)});
  const drop = useDroppable({id:stage});
  return <section className={'pipeline-column '+(drop.isOver?'over':'')} ref={drop.setNodeRef}>
    <div className="panel-title"><span className={'pill '+statusClass(stage)}>{stage}</span><span className="muted">{query.data?.total??'–'}</span></div>
    {query.isPending?<Loading/>:query.error?<ErrorBox message={query.error.message}/>:query.data.items.length?
      query.data.items.map(lead=><PipelineCard key={lead._id} lead={lead} onMove={onMove}/>):<p className="column-empty">No leads on this page</p>}
    {query.data&&(page>1||query.data.total>20)&&<div className="column-paging"><button className="button secondary" disabled={page===1} onClick={()=>setPage(page-1)}>Prev</button>
      <button className="button secondary" disabled={page*20>=query.data.total} onClick={()=>setPage(page+1)}>Next</button></div>}
  </section>;
}
export function Pipeline() {
  const sensors = useSensors(useSensor(PointerSensor,{activationConstraint:{distance:6}}));
  const move = useLeadChange(({id,status}:{id:string;status:Lead['status']})=>api('/leads/'+id,'PATCH',{status}),'Pipeline updated');
  function change(id:string,status:Lead['status']) {move.mutate({id,status});}
  function dropped(event:DragEndEvent) {
    if (event.over && event.over.id!==event.active.data.current?.status) change(String(event.active.id),event.over.id as Lead['status']);
  }
  return <><PageTitle title="Pipeline" detail="Move leads between stages as deals progress."/>
    <DndContext onDragEnd={dropped} sensors={sensors}><div className="pipeline">{stages.map(stage=><PipelineColumn key={stage} stage={stage} onMove={change}/>)}</div></DndContext></>;
}
