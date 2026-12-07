import { classify } from '../../../../packages/shared/ai';
import { HttpError, type Config } from '../middleware/security';
import { Lead } from '../models';
import { queueOutbound } from './outbound-worker';
import { getWorkspace, qualifyLead } from './qualification';

const maxAttempts = 3;
const leaseMs = 120_000;

export function newQualificationJob(enabled:boolean) {
  const now = new Date();
  return enabled ? {qualificationJob:{status:'Queued',attempts:0,availableAt:now,queuedAt:now}} : {};
}

export async function processQualification(config:Config) {
  if (!config.GEMINI_API_KEY) return false;
  const now = new Date();
  const lease = new Date(now.getTime()+leaseMs);
  await Lead.updateMany({'qualificationJob.status':'Running','qualificationJob.availableAt':{$lte:now},'qualificationJob.attempts':{$gte:maxAttempts}},
    {$set:{'qualificationJob.status':'Failed','qualificationJob.finishedAt':now,'qualificationJob.message':'The worker stopped during the final attempt.'},
      $unset:{'qualificationJob.availableAt':1}},{timestamps:false});
  const lead = await Lead.findOneAndUpdate({
    'qualificationJob.status':{$in:['Queued','Running']},
    'qualificationJob.availableAt':{$lte:now},'qualificationJob.attempts':{$lt:maxAttempts},
  },{$set:{'qualificationJob.status':'Running','qualificationJob.availableAt':lease},
    $unset:{'qualificationJob.message':1},$min:{'qualificationJob.startedAt':now},$inc:{'qualificationJob.attempts':1}},
  {new:true,sort:{'qualificationJob.availableAt':1},timestamps:false}).lean();
  if (!lead?.qualificationJob) return false;

  const workspace = String(lead.workspace);
  const claim = {_id:lead._id,workspace:lead.workspace,'qualificationJob.status':'Running',
    'qualificationJob.attempts':lead.qualificationJob.attempts,'qualificationJob.availableAt':lease};
  const finish = {'qualificationJob.availableAt':1};
  try {
    if (!(await getWorkspace(workspace)).settings.autoQualify) {
      await Lead.updateOne(claim,{$set:{'qualificationJob.status':'Cancelled','qualificationJob.finishedAt':new Date(),
        'qualificationJob.message':'Automatic qualification was disabled in workspace settings.'},$unset:finish},{timestamps:false});
      return true;
    }
    const qualification = await qualifyLead(config,workspace,lead);
    const classification = classify(lead.scoreOverride?.score??qualification.score);
    const result = await Lead.updateOne({...claim,updatedAt:lead.updatedAt},
      {$set:{qualification,classification,...queueOutbound(config,workspace,classification),'qualificationJob.status':'Completed','qualificationJob.finishedAt':new Date()},
        $unset:finish,$push:{activity:{text:'Automatic Gemini qualification completed'}}});
    if (!result.modifiedCount) throw new HttpError(409,'The lead changed during qualification.');
  } catch (error) {
    const temporary = !(error instanceof HttpError) || [409,429,502,504].includes(error.status);
    if (temporary && lead.qualificationJob.attempts<maxAttempts) {
      const availableAt = new Date(Date.now()+30_000*2**(lead.qualificationJob.attempts-1));
      await Lead.updateOne(claim,{$set:{'qualificationJob.status':'Queued','qualificationJob.availableAt':availableAt,
        'qualificationJob.message':'A temporary error occurred. A retry is scheduled.'}},{timestamps:false});
    } else {
      const message = error instanceof HttpError ? error.message : 'Automatic qualification failed. Try qualifying manually.';
      await Lead.updateOne(claim,{$set:{'qualificationJob.status':'Failed','qualificationJob.finishedAt':new Date(),'qualificationJob.message':message},$unset:finish},{timestamps:false});
    }
  }
  return true;
}

export function startQualificationWorker(config:Config) {
  let active:Promise<unknown>|undefined;
  const interval = config.GEMINI_API_KEY ? setInterval(()=>{
    if (!active) active = processQualification(config)
      .catch(()=>console.error('Automatic qualification worker failed'))
      .finally(()=>{active=undefined;});
  },3000) : undefined;
  return async ()=>{
    clearInterval(interval);
    await active;
  };
}
