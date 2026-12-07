import { Router, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { captureInput, leadInput, leadPatch, sources, stages } from '../../../../packages/shared/index';
import { Lead, Workspace } from '../models';
import { HttpError, identity } from '../middleware/security';
import { newQualificationJob } from '../services/qualification-worker';
import { digest } from '../services/security';

const id = z.string().regex(/^[a-f0-9]{24}$/);
const query = z.object({
  q:z.string().trim().max(100).optional(), status:z.enum(stages).optional(), source:z.enum(sources).optional(),
  sort:z.enum(['newest','oldest','name']).default('newest'),
  page:z.coerce.number().int().min(1).max(10000).default(1),
  limit:z.coerce.number().int().min(1).max(100).default(20),
});
const scopedLead = (req:Request) => ({workspace:identity(req).workspaceId,_id:id.parse(req.params.id)});
function required<T>(result:T|null):T {
  if (!result) throw new HttpError(404,'Lead or workspace not found.');
  return result;
}

export const leadRoutes = Router();
leadRoutes.get('/',async (req,res) => {
  const {q,status,source,sort,page,limit} = query.parse(req.query);
  const pattern = q && new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i');
  const filter = {workspace:identity(req).workspaceId,...(status && {status}),...(source && {source}),
    ...(pattern && {$or:[{name:pattern},{email:pattern},{company:pattern}]})};
  const order = {newest:'-createdAt -_id',oldest:'createdAt _id',name:'name _id'}[sort];
  const [items,total] = await Promise.all([
    Lead.find(filter).sort(order).skip((page-1)*limit).limit(limit).select('-notes -activity -qualification -scoreOverride -draft -sheetsJob -telegramJob').lean(),
    Lead.countDocuments(filter),
  ]);
  res.json({data:{items,total,page,limit}});
});
leadRoutes.post('/',async (req,res) => {
  const lead = await Lead.create({...leadInput.parse(req.body),workspace:identity(req).workspaceId,activity:[{text:'Lead created'}]});
  res.status(201).json({data:lead});
});
leadRoutes.get('/:id',async (req,res) => {
  res.json({data:required(await Lead.findOne(scopedLead(req)).select('-sheetsJob -telegramJob').lean())});
});
leadRoutes.patch('/:id',async (req,res) => {
  const update = leadPatch.parse(req.body);
  const filter = scopedLead(req);
  if (update.classification !== undefined && await Lead.exists({...filter,qualification:{$exists:true}})) {
    throw new HttpError(409,'Use the qualification score override to change this classification.');
  }
  const query = update.classification === undefined ? filter : {...filter,qualification:{$exists:false}};
  const text = update.status && Object.keys(update).length === 1 ? 'Moved to '+update.status : 'Lead details updated';
  res.json({data:required(await Lead.findOneAndUpdate(query,{$set:update,$push:{activity:{text}}},
    {new:true,runValidators:true}).lean())});
});
leadRoutes.delete('/:id',async (req,res) => {
  required(await Lead.findOneAndDelete(scopedLead(req)));
  res.json({data:null});
});
leadRoutes.post('/:id/notes',async (req,res) => {
  const note = z.object({text:z.string().trim().min(1).max(2000)}).parse(req.body);
  res.json({data:required(await Lead.findOneAndUpdate(scopedLead(req),{$push:{notes:note,activity:{text:'Note added'}}},
    {new:true,runValidators:true}).lean())});
});

export const captureRoutes = Router();
captureRoutes.use(['/capture','/ingest'],rateLimit({windowMs:60_000,limit:20,standardHeaders:'draft-8',legacyHeaders:false,
  handler:()=>{throw new HttpError(429,'Too many submissions. Try again later.');}}));
captureRoutes.get('/capture/:workspaceId',async (req,res) => {
  const workspace = required(await Workspace.findById(id.parse(req.params.workspaceId)).select('name').lean());
  res.json({data:{name:workspace.name}});
});
captureRoutes.post('/capture/:workspaceId',async (req,res) => {
  const workspace = id.parse(req.params.workspaceId);
  const record = required(await Workspace.findById(workspace).select('aiPreferences demo').lean());
  if (record.demo) throw new HttpError(403,'Public capture is unavailable for fictional demo records.');
  const lead = captureInput.parse(req.body);
  await Lead.updateOne({workspace,email:lead.email},{$setOnInsert:{...lead,...newQualificationJob(record.aiPreferences?.autoQualify===true),createdAt:new Date(),updatedAt:new Date(),source:'Website',status:'New',activity:[{text:'Captured from website'}]}},
    {upsert:true,runValidators:true,timestamps:false}).catch((error:unknown)=>{
      if (!(typeof error === 'object' && error && 'code' in error && error.code === 11000)) throw error;
    });
  res.status(202).json({data:null});
});
captureRoutes.post('/ingest/:workspaceId',async (req,res) => {
  const workspace = id.parse(req.params.workspaceId);
  const record = await Workspace.findById(workspace).select('ingestionHash aiPreferences demo').lean();
  const supplied = req.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
  if (!supplied || !record?.ingestionHash ||
    !timingSafeEqual(Buffer.from(digest(supplied),'hex'),Buffer.from(record.ingestionHash,'hex'))) {
    throw new HttpError(401,'Invalid ingestion credentials.');
  }
  if (record.demo) throw new HttpError(403,'Public capture is unavailable for fictional demo records.');
  const lead = captureInput.parse(req.body);
  const key = {workspace,email:lead.email};
  const result = await Lead.findOneAndUpdate(key,{$setOnInsert:{...lead,...newQualificationJob(record.aiPreferences?.autoQualify===true),createdAt:new Date(),updatedAt:new Date(),source:'Webhook',status:'New',activity:[{text:'Received by webhook'}]}},
    {upsert:true,new:true,runValidators:true,timestamps:false}).catch((error:unknown)=>{
      if (typeof error === 'object' && error && 'code' in error && error.code === 11000) return Lead.findOne(key);
      throw error;
    });
  res.json({data:{id:required(result)._id}});
});
export const workspaceRoutes = Router();
workspaceRoutes.post('/ingestion-token',async (req,res) => {
  const token = randomBytes(32).toString('hex');
  required(await Workspace.findByIdAndUpdate(identity(req).workspaceId,{ingestionHash:digest(token)}));
  res.json({data:{token}});
});
