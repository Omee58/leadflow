import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { qualificationStatuses, type FollowUp, type Page, type QualificationRun } from '../../../packages/shared/operations';
import { OutboundHistory } from './outbound';
import { api } from './api';
import { Empty, ErrorBox, Loading, Modal, PageTitle } from './components/ui';
import { useLeadChange } from './useLeadChange';

const dateTime = (value?:string) => value ? new Date(value).toLocaleString() : '—';
function Paging({page,total,limit,onPage}:{page:number;total:number;limit:number;onPage:(page:number)=>void}) {
  if (page===1&&total<=limit) return null;
  return <div className="pagination"><span>Page {page}</span><div>
    <button className="button secondary" disabled={page===1} onClick={()=>onPage(page-1)}>Previous</button>
    <button className="button secondary" disabled={page*limit>=total} onClick={()=>onPage(page+1)}>Next</button>
  </div></div>;
}

export function FollowUps() {
  const [search,setSearch] = useSearchParams();
  const when = search.get('when')==='upcoming'?'upcoming':'due';
  const [page,setPage] = useState(1);
  const [selected,setSelected] = useState<FollowUp|null>(null);
  const query = useQuery({queryKey:['leads','follow-ups',when,page],queryFn:()=>api<Page<FollowUp>>('/operations/follow-ups?when='+when+'&page='+page),
    refetchInterval:30_000});
  const complete = useLeadChange((item:FollowUp)=>api('/operations/follow-ups/'+item._id+'/complete','POST',{scheduledFor:item.followUp}),
    'Follow-up completed',()=>setSelected(null));
  return <><PageTitle title="Follow-ups" detail="Review reminders for open leads and mark them complete after you follow up."/>
    <section className="panel">
      <div className="filters" role="group" aria-label="Follow-up schedule">{(['due','upcoming'] as const).map(item=>
        <button key={item} className={'button '+(item===when?'primary':'secondary')} aria-pressed={item===when}
          onClick={()=>{setPage(1);setSearch({when:item});}}>{item==='due'?'Due':'Upcoming'}</button>)}</div>
      {query.isPending?<Loading/>:query.error?<ErrorBox message={query.error.message}/>:<>
        {query.data.items.length?<div className="table-scroll"><table><thead><tr><th>Lead</th><th>Company</th><th>Scheduled for</th><th>Action</th></tr></thead>
          <tbody>{query.data.items.map(item=><tr key={item._id}><td><Link className="review-link" to={'/leads/'+item._id}>{item.name}</Link></td>
            <td>{item.company||'—'}</td><td>{dateTime(item.followUp)}</td><td><button className="button secondary" onClick={()=>{complete.reset();setSelected(item);}}>Mark complete</button></td>
          </tr>)}</tbody></table></div>:<Empty title={when==='due'?'No follow-ups due':'No upcoming follow-ups'} detail="Schedule the next follow-up from a lead’s details."/>}
        <Paging {...query.data} onPage={setPage}/>
      </>}
    </section>
    {selected&&<Modal title="Complete follow-up?" description={'Mark the reminder for '+selected.name+' as complete. The action will be recorded on the lead.'} onClose={()=>setSelected(null)}>
      {complete.error&&<ErrorBox message={complete.error.message}/>}
      <div className="form-actions"><button className="button secondary" onClick={()=>setSelected(null)}>Cancel</button>
        <button className="button primary" disabled={complete.isPending} onClick={()=>complete.mutate(selected)}>Mark complete</button></div>
    </Modal>}
  </>;
}

export function AutomationHistory() {
  const [status,setStatus] = useState('');
  const [page,setPage] = useState(1);
  const query = useQuery({queryKey:['leads','qualification-runs',status,page],queryFn:()=>api<Page<QualificationRun>>(
    '/operations/qualifications?page='+page+(status?'&status='+status:'')),refetchInterval:10_000});
  return <><PageTitle title="Automation history" detail="Track automatic qualification attempts and results for leads in your workspace."/>
    <section className="panel"><div className="filters"><label>Status<select value={status} onChange={event=>{setStatus(event.target.value);setPage(1);}}>
      <option value="">All statuses</option>{qualificationStatuses.map(value=><option key={value}>{value}</option>)}</select></label></div>
      {query.isPending?<Loading/>:query.error?<ErrorBox message={query.error.message}/>:<>
        {query.data.items.length?<div className="table-scroll"><table><thead><tr><th>Lead</th><th>Status</th><th>Attempts</th><th>Queued</th><th>Started</th><th>Finished</th><th>Details</th></tr></thead><tbody>
          {query.data.items.map(({_id,name,qualificationJob:job})=><tr key={_id}>
            <td><Link className="review-link" to={'/leads/'+_id}>{name}</Link></td><td><span className="pill">{job.status}</span></td>
            <td>{job.attempts}</td><td>{dateTime(job.queuedAt)}</td><td>{dateTime(job.startedAt)}</td><td>{dateTime(job.finishedAt)}</td>
            <td className="draft-subject">{job.message??'—'}</td>
          </tr>)}
        </tbody></table></div>:<Empty title="No matching qualification runs" detail="New form and webhook leads appear here when automatic qualification is enabled."/>}
        <Paging {...query.data} onPage={setPage}/>
      </>}
    </section><OutboundHistory/></>;
}
