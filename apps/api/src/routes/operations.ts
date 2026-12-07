import { Router } from 'express';
import { z } from 'zod';
import { qualificationStatuses } from '../../../../packages/shared/operations';
import { HttpError, identity } from '../middleware/security';
import { Lead } from '../models';

const pageInput = z.coerce.number().int().min(1).max(10000).default(1);
const pageSize = 20;
const openStatus = {$nin:['Won','Lost']};
export const operationsRoutes = Router();

operationsRoutes.get('/follow-ups',async(req,res)=>{
  const {page,when} = z.object({page:pageInput,when:z.enum(['due','upcoming']).default('due')}).parse(req.query);
  const now = new Date();
  const filter = {workspace:identity(req).workspaceId,status:openStatus,
    followUp:when==='due'?{$type:'date' as const,$lte:now}:{$gt:now}};
  const [items,total] = await Promise.all([
    Lead.find(filter).select('name company followUp').sort({followUp:1,_id:1}).skip((page-1)*pageSize).limit(pageSize).lean(),
    Lead.countDocuments(filter),
  ]);
  res.json({data:{items,total,page,limit:pageSize}});
});

operationsRoutes.post('/follow-ups/:id/complete',async(req,res)=>{
  const id = z.string().regex(/^[a-f0-9]{24}$/).parse(req.params.id);
  const {scheduledFor} = z.object({scheduledFor:z.iso.datetime()}).parse(req.body);
  const workspace = identity(req).workspaceId;
  const updated = await Lead.updateOne({_id:id,workspace,status:openStatus,followUp:new Date(scheduledFor)},
    {$set:{followUp:null},$push:{activity:{text:'Follow-up completed'}}});
  if (!updated.modifiedCount) {
    if (!(await Lead.exists({_id:id,workspace}))) throw new HttpError(404,'Lead not found.');
    throw new HttpError(409,'The follow-up changed. Refresh and try again.');
  }
  res.json({data:null});
});

operationsRoutes.get('/qualifications',async(req,res)=>{
  const {page,status} = z.object({page:pageInput,status:z.enum(qualificationStatuses).optional()}).parse(req.query);
  const filter = {workspace:identity(req).workspaceId,'qualificationJob.status':status??{$exists:true}};
  const [items,total] = await Promise.all([
    Lead.find(filter).select('name qualificationJob').sort({'qualificationJob.queuedAt':-1,_id:-1})
      .skip((page-1)*pageSize).limit(pageSize).lean(),
    Lead.countDocuments(filter),
  ]);
  res.json({data:{items:items.map(({_id,name,qualificationJob:job})=>({_id,name,qualificationJob:{
    status:job?.status,attempts:job?.attempts,queuedAt:job?.queuedAt,startedAt:job?.startedAt,
    finishedAt:job?.finishedAt,message:job?.message,
  }})),total,page,limit:pageSize}});
});
