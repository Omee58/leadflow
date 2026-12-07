import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { Page } from '../../../packages/shared/operations';
import { api } from './api';
import { Empty, ErrorBox, Loading } from './components/ui';

const services = {sheets:'Google Sheets',telegram:'Telegram'} as const;
type Service = keyof typeof services;
type Connection = {configured:boolean;verified:boolean;lastSuccess:string|null};
type OutboundStatus = Record<Service,Connection>&{workspaceId:string};
type Run = {_id:string;name:string;status:string;attempts:number;startedAt?:string;finishedAt?:string;message?:string};
const dateTime = (value?:string) => value?new Date(value).toLocaleString():'—';
export function OutboundSettings() {
  const query = useQuery({queryKey:['outbound-status'],queryFn:()=>api<OutboundStatus>('/outbound/status'),refetchInterval:30_000});
  return <section className="panel panel-pad stack"><h2>Google Sheets and Telegram</h2>
    {query.isPending?<Loading/>:query.error?<ErrorBox message={query.error.message}/>:<>
      <label>Workspace ID<input readOnly value={query.data.workspaceId} onFocus={event=>event.target.select()}/></label>
      {(Object.keys(services) as Service[]).map(service=>{
        const connection = query.data[service];
        return <div className="event" key={service}><strong>{services[service]}</strong>
          <small>{connection.verified?'Last successful operation '+new Date(connection.lastSuccess!).toLocaleString():
            connection.configured?'Configured · awaiting successful operation':'Disconnected · configure on the API server'}</small></div>;
      })}
      <Link className="review-link" to="/automation">View integration history</Link>
    </>}
  </section>;
}
export function OutboundHistory() {
  const [service,setService] = useState<Service>('sheets');
  const [page,setPage] = useState(1);
  const query = useQuery({queryKey:['outbound-history',service,page],queryFn:()=>api<Page<Run>>('/outbound/history?service='+service+'&page='+page),
    refetchInterval:10_000});
  return <section className="panel mt-4"><div className="panel-pad"><h2>Integration history</h2></div>
    <div className="filters" role="group" aria-label="External integration">{(Object.keys(services) as Service[]).map(item=>
      <button key={item} className={'button '+(item===service?'primary':'secondary')} aria-pressed={item===service}
        onClick={()=>{setService(item);setPage(1);}}>{services[item]}</button>)}</div>
    {query.isPending?<Loading/>:query.error?<ErrorBox message={query.error.message}/>:<>
      {query.data.items.length?<div className="table-scroll"><table><thead><tr><th>Lead</th><th>Status</th><th>Attempts</th><th>Started</th><th>Finished</th><th>Details</th></tr></thead><tbody>
        {query.data.items.map(item=><tr key={item._id}><td><Link className="review-link" to={'/leads/'+item._id}>{item.name}</Link></td>
          <td><span className="pill">{item.status}</span></td><td>{item.attempts}</td><td>{dateTime(item.startedAt)}</td>
          <td>{dateTime(item.finishedAt)}</td><td className="draft-subject">{item.message??'—'}</td></tr>)}
      </tbody></table></div>:<Empty title="No integration runs" detail="Runs appear here after an enabled integration receives a newly qualified lead."/>}
      {(page>1||query.data.total>query.data.limit)&&<div className="pagination"><span>Page {page}</span><div>
        <button className="button secondary" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button>
        <button className="button secondary" disabled={page*query.data.limit>=query.data.total} onClick={()=>setPage(page+1)}>Next</button>
      </div></div>}
    </>}
  </section>;
}
