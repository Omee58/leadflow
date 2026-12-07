import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { ApprovalItem } from '../../../packages/shared/ai';
import { api } from './api';
import { ErrorBox, Loading } from './components/ui';

type GmailStatus = {configured:boolean;connected:boolean;email:string|null;lastSentAt:string|null};
const key = ['gmail-status'];
const status = () => api<GmailStatus>('/gmail/status');
const feedback:Record<string,string> = {
  declined:'Google authorization was cancelled.',
  permissions:'Google did not grant the required send permission or offline access.',
  invalid:'The connection request expired. Start again.',
  unconfigured:'Gmail OAuth configuration is missing.',
  failed:'Gmail connection failed. Check Google OAuth and try again.',
};

export function GmailSettings() {
  const [params] = useSearchParams();
  const cache = useQueryClient();
  const connection = useQuery({queryKey:key,queryFn:status});
  const connect = useMutation({mutationFn:()=>api<{url:string}>('/gmail/connect','POST'),
    onSuccess:result=>location.assign(result.url)});
  const disconnect = useMutation({mutationFn:()=>api('/gmail/connection','DELETE'),
    onSuccess:()=>cache.invalidateQueries({queryKey:key})});
  if (connection.isPending) return <Loading/>;
  if (connection.error) return <ErrorBox message={connection.error.message}/>;
  const gmail = connection.data;
  const outcome = params.get('gmail');
  const error = connect.error?.message??disconnect.error?.message??(outcome&&Object.hasOwn(feedback,outcome)?feedback[outcome]:null);
  return <section className="panel panel-pad stack"><h2>Gmail</h2>
    <p className="muted">{gmail.connected?'Connected as '+gmail.email:gmail.configured?'Connect a Gmail account to send approved drafts.':'Set Google OAuth credentials and the encryption key on the API server to enable Gmail.'}</p>
    {gmail.lastSentAt&&<p className="muted">Last Gmail send {new Date(gmail.lastSentAt).toLocaleString()}</p>}
    {error&&<ErrorBox message={error}/>}
    {gmail.configured&&<div className="form-actions start">
      <button className="button secondary" disabled={connect.isPending||disconnect.isPending} onClick={()=>connect.mutate()}>{gmail.connected?'Reconnect Gmail':'Connect Gmail'}</button>
      {gmail.connected&&<button className="button secondary" disabled={connect.isPending||disconnect.isPending} onClick={()=>disconnect.mutate()}>Disconnect Gmail</button>}
    </div>}
  </section>;
}

export function GmailDelivery({item,onClose}:{item:ApprovalItem;onClose:()=>void}) {
  const [confirm,setConfirm] = useState(false);
  const cache = useQueryClient();
  const connection = useQuery({queryKey:key,queryFn:status});
  const send = useMutation({
    mutationFn:()=>api('/gmail/leads/'+item._id+'/send','POST',{revision:item.draft.revision}),
    onSettled:async()=>{
      await Promise.all([cache.invalidateQueries({queryKey:['leads']}),cache.invalidateQueries({queryKey:key})]);
    },
    onSuccess:onClose,
  });
  const delivery = item.draft.delivery;
  if (delivery?.status==='Sent') return <p role="status">Accepted by Gmail {delivery.sentAt&&new Date(delivery.sentAt).toLocaleString()}.</p>;
  if (delivery) return <p role="status">{delivery.status==='Sending'?'A Gmail send was started.':'Gmail delivery could not be confirmed.'} Check your Sent folder before taking further action.</p>;
  if (connection.isPending) return <Loading/>;
  if (connection.error) return <ErrorBox message={connection.error.message}/>;
  if (!connection.data.connected) return <p><Link className="review-link" to="/settings">Connect Gmail in Workspace settings</Link> to send this draft.</p>;
  return <div className="stack">
    {send.error&&<ErrorBox message={send.error.message}/>}
    {confirm&&<p>Send from {connection.data.email} to {item.draft.recipient}?</p>}
    <div className="form-actions start">
      <button type="button" className="button primary" disabled={send.isPending||Boolean(send.error)}
        onClick={()=>confirm?send.mutate():setConfirm(true)}>
        {send.isPending?'Sending…':confirm?'Confirm send':'Send approved email'}
      </button>
      {confirm&&!send.isPending&&<button type="button" className="button secondary" onClick={()=>setConfirm(false)}>Cancel</button>}
    </div>
  </div>;
}
