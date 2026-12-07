import type { Config } from '../middleware/security';
import { Lead, SheetCounter } from '../models';
import { fingerprint, integrationJobs, outboundSettings, OutboundError, sendTelegramAlert, writeSheetRow, type IntegrationJob } from './outbound';

const maxAttempts = 3;
const leaseMs = 90_000;

export function queueOutbound(config:Config,workspace:string,classification:string) {
  const {workspace:target,spreadsheet,telegram} = outboundSettings(config);
  if (!target || workspace!==target) return {};
  const availableAt = new Date();
  return {
    ...(spreadsheet&&{sheetsJob:{status:'Queued',destination:fingerprint(spreadsheet),attempts:0,availableAt}}),
    ...(telegram&&classification==='Hot'&&{telegramJob:{status:'Queued',destination:fingerprint(telegram),attempts:0,availableAt}}),
  };
}

export async function processOutbound(config:Config,kind:IntegrationJob) {
  const {workspace,spreadsheet,telegram} = outboundSettings(config);
  const destination = kind==='sheetsJob'?spreadsheet:telegram;
  if (!workspace||!destination) return;
  const target = fingerprint(destination);
  const field = (property:string) => kind+'.'+property;
  const now = new Date();
  const lease = new Date(now.getTime()+leaseMs);
  const scoped = {workspace,[field('destination')]:target};
  const expired = {...scoped,[field('status')]:'Running',[field('availableAt')]:{$lte:now}};
  const terminal = kind==='telegramJob'?'Unconfirmed':'Failed';
  await Lead.updateMany(kind==='telegramJob'?expired:{...expired,[field('attempts')]:{$gte:maxAttempts}},
    {$set:{[field('status')]:terminal,[field('finishedAt')]:now,[field('message')]:kind==='telegramJob'
      ?'Telegram delivery was interrupted. Check the destination chat.':'Sheets sync stopped during the final attempt.'},
    $unset:{[field('availableAt')]:1}},{timestamps:false});
  const lead = await Lead.findOneAndUpdate({
    ...scoped,[field('status')]:kind==='telegramJob'?'Queued':{$in:['Queued','Running']},
    [field('availableAt')]:{$lte:now},[field('attempts')]:{$lt:maxAttempts},
  },{$set:{[field('status')]:'Running',[field('availableAt')]:lease},$min:{[field('startedAt')]:now},
    $unset:{[field('message')]:1},$inc:{[field('attempts')]:1}},
  {new:true,sort:{[field('availableAt')]:1},timestamps:false}).lean();
  const job = lead?.[kind];
  if (!lead||!job) return;
  const claim = {...scoped,_id:lead._id,[field('status')]:'Running',[field('attempts')]:job.attempts,[field('availableAt')]:lease};
  try {
    const score = lead.scoreOverride?.score??(lead.qualification?.score as number|undefined);
    if (kind==='telegramJob') {
      if (lead.classification!=='Hot'||score===undefined) {
        throw new OutboundError('The lead is no longer classified as hot.','failed');
      }
      await sendTelegramAlert(config,destination,String(lead._id),score);
    } else {
      let row = job.row;
      if (!row) {
        // Row 1 is reserved for headings. A crash before saving the reservation can leave a gap.
        const counter = await SheetCounter.findOneAndUpdate({_id:target},{$inc:{row:1}},{upsert:true,new:true});
        row = counter.row+1;
        if (!(await Lead.updateOne(claim,{$set:{[field('row')]:row}},{timestamps:false})).modifiedCount) return;
      }
      await writeSheetRow(config,destination,row,[String(lead._id),lead.createdAt.toISOString(),lead.name,lead.email,
        lead.company??'',lead.source??'',lead.classification??'',score??'']);
    }
    await Lead.updateOne(claim,{$set:{[field('status')]:'Completed',[field('finishedAt')]:new Date()},
      $unset:{[field('availableAt')]:1,[field('message')]:1}},{timestamps:false});
  } catch(error) {
    const failure = error instanceof OutboundError?error:new OutboundError(kind==='telegramJob'
      ?'Telegram did not confirm the alert. Check the destination chat.':'Sheets is temporarily unavailable.',
    kind==='telegramJob'?'unknown':'retry');
    if (failure.outcome==='retry'&&job.attempts<maxAttempts) {
      await Lead.updateOne(claim,{$set:{[field('status')]:'Queued',[field('message')]:failure.message,
        [field('availableAt')]:new Date(Date.now()+60_000*2**(job.attempts-1))}},{timestamps:false});
      return;
    }
    await Lead.updateOne(claim,{$set:{[field('status')]:failure.outcome==='unknown'?'Unconfirmed':'Failed',
      [field('finishedAt')]:new Date(),[field('message')]:failure.message},$unset:{[field('availableAt')]:1}},{timestamps:false});
  }
}

export function startOutboundWorker(config:Config) {
  const {workspace,spreadsheet,telegram} = outboundSettings(config);
  let active:Promise<unknown>|undefined;
  const timer = workspace&&(spreadsheet||telegram)?setInterval(()=>{
    if (!active) active=Promise.allSettled(integrationJobs.map(kind=>processOutbound(config,kind)))
      .then(results=>{if (results.some(result=>result.status==='rejected')) console.error('Outbound worker failed');})
      .finally(()=>{active=undefined;});
  },4000):undefined;
  return async()=>{clearInterval(timer);await active;};
}
