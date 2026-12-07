import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Activity, CalendarClock, ChevronRight, ListChecks } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Dashboard as DashboardData } from '../../../packages/shared/index';
import { api } from './api';
import { Empty, ErrorBox, Loading } from './components/ui';
import { date, initials, LeadTable } from './leads';

const shortDate = (value:string) => new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'}).format(new Date(value+'T12:00:00'));
const scheduledAt = (value:string) => new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(value));

export function Dashboard({onAdd}:{onAdd:()=>void}) {
  const query = useQuery({queryKey:['dashboard'],queryFn:()=>api<DashboardData>('/dashboard'),refetchInterval:30_000});
  if (query.isPending) return <Loading/>;
  if (query.error) return <ErrorBox message={query.error.message}/>;
  return <DashboardContent data={query.data} onAdd={onAdd}/>;
}

function DashboardContent({data,onAdd}:{data:DashboardData;onAdd:()=>void}) {
  const [days,setDays] = useState(14);
  const {totals,sources,recent,upcoming}=data;
  const trend = data.trend.slice(-days);
  const winRate = totals.closed?Math.round(totals.won/totals.closed*100)+'%':'—';
  const volume = trend.reduce((sum,day)=>sum+day.count,0);
  return <div className="dashboard">
    <section className="overview-hero" aria-labelledby="overview-title">
      <div className="hero-summary">
        <h1 id="overview-title">Sales overview</h1>
        <div className="hero-number"><strong>{totals.total}</strong><span>Total leads</span></div>
        <dl className="hero-metrics">
          <div><dt>New</dt><dd>{totals.new}</dd></div>
          <div><dt>Hot</dt><dd>{totals.hot}</dd></div>
          <div><dt>Win rate</dt><dd>{winRate}</dd></div>
        </dl>
      </div>
      <div className="hero-activity">
        <div className="hero-chart-head">
          <div><h2>Incoming inquiries <span>{volume}</span></h2><p>{shortDate(trend[0].day)} – {shortDate(trend.at(-1)!.day)}</p></div>
          <div className="period-control" role="group" aria-label="Inquiry activity period">
            {[7,14].map(value=><button key={value} type="button" aria-pressed={days===value}
              onClick={()=>setDays(value)}>{value} days</button>)}
          </div>
        </div>
        <div className="activity-chart" aria-label="Daily inquiry volume">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <AreaChart data={trend} margin={{top:12,right:10,bottom:0,left:-29}}>
              <defs><linearGradient id="inquiry-area" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#79aaff" stopOpacity={.30}/><stop offset="100%" stopColor="#79aaff" stopOpacity={.02}/>
              </linearGradient></defs>
              <CartesianGrid vertical={false} stroke="#a9baf044" strokeDasharray="2 5"/>
              <XAxis dataKey="day" tickLine={false} axisLine={false} minTickGap={21} tick={{fill:'#c0cbec',fontSize:12}} tickFormatter={shortDate}/>
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{fill:'#c0cbec',fontSize:12}} domain={[0,(max:number)=>Math.max(3,max)]}/>
              <Tooltip labelFormatter={value=>date(String(value)+'T12:00:00')} cursor={{stroke:'#a9baf077'}}
                contentStyle={{background:'#f5f7ff',border:'none',borderRadius:8,color:'#182141'}}/>
              <Area dataKey="count" name="Inquiries" type="linear" stroke="#91baff" strokeWidth={2.5}
                fill="url(#inquiry-area)" dot={{r:2,fill:'#b5d0ff',strokeWidth:0}} activeDot={{r:4}} isAnimationActive={false}/>
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>

    <section className="action-section" aria-labelledby="action-title">
      <h2 id="action-title">Next actions</h2>
      <div className="action-list">
        <Link className="action-link" to="/follow-ups">
          <span className="action-icon followup-icon"><CalendarClock size={21} aria-hidden="true"/></span>
          <span><strong>Follow up</strong><small>{data.dueFollowUpCount
            ?data.dueFollowUpCount+(data.dueFollowUpCount===1?' lead is due':' leads are due')
            :'No reminders due'}</small></span><ChevronRight size={18} aria-hidden="true" className="action-chevron"/>
        </Link>
        <Link className="action-link" to="/approvals">
          <span className="action-icon draft-icon"><ListChecks size={21} aria-hidden="true"/></span>
          <span><strong>Review drafts</strong><small>{data.pendingApprovals
            ?data.pendingApprovals+(data.pendingApprovals===1?' draft waiting':' drafts waiting')
            :'No drafts waiting'}</small></span><ChevronRight size={18} aria-hidden="true" className="action-chevron"/>
        </Link>
        <Link className="action-link" to="/automation">
          <span className="action-icon automation-icon"><Activity size={21} aria-hidden="true"/></span>
          <span><strong>Check automation</strong><small>{data.automation.completed} completed · {data.automation.failed} failed</small></span>
          <ChevronRight size={18} aria-hidden="true" className="action-chevron"/>
        </Link>
      </div>
    </section>

    <section className="panel recent-section">
      <div className="panel-title panel-pad"><h2>Recent inquiries</h2><Link className="button secondary" to="/leads">All leads</Link></div>
      {recent.length?<LeadTable items={recent}/>:<Empty title="No inquiries yet" detail="Add your first lead to start tracking the pipeline.">
        <button className="button secondary" onClick={onAdd}>Add first lead</button></Empty>}
    </section>

    <div className="dashboard-support">
      <section className="panel panel-pad">
        <div className="panel-title"><h2>Follow-up schedule</h2><Link className="review-link" to="/follow-ups?when=upcoming">View schedule</Link></div>
        <div className="followup-list">
          {data.dueFollowUps.slice(0,3).map(lead=><Link className="followup-row" key={lead._id} to={'/leads/'+lead._id}>
            <span className="avatar">{initials(lead.name)}</span><strong>{lead.name}</strong><small className="overdue">Due {scheduledAt(lead.followUp)}</small></Link>)}
          {upcoming.slice(0,3).map(lead=><Link className="followup-row" key={lead._id} to={'/leads/'+lead._id}>
            <span className="avatar">{initials(lead.name)}</span><strong>{lead.name}</strong><small>{scheduledAt(lead.followUp!)}</small></Link>)}
          {!data.dueFollowUps.length&&!upcoming.length&&<p className="muted">No follow-ups scheduled.</p>}
        </div>
      </section>
      <section className="panel panel-pad">
        <h2>Lead sources</h2>
        {sources.length?<div className="source-breakdown">{sources.map(source=><div key={source.name}>
          <div><span>{source.name}</span><strong>{source.count}</strong></div>
          <div className="source-track"><span style={{width:(source.count/totals.total*100)+'%'}}/></div>
        </div>)}</div>:<p className="muted">No lead sources yet.</p>}
        {!!totals.total&&<p className="source-note">{totals.warm} warm · {totals.cold} cold</p>}
      </section>
    </div>
  </div>;
}
