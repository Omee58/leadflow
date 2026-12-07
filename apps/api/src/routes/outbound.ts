import { Router } from 'express';
import { z } from 'zod';
import { identity, type Config } from '../middleware/security';
import { Lead } from '../models';
import { fingerprint, integrationJobs, outboundSettings } from '../services/outbound';

const services = {sheets:'sheetsJob',telegram:'telegramJob'} as const;

export function outboundRoutes(config:Config) {
  const router = Router();
  const settings = outboundSettings(config);
  router.get('/status',async(req,res)=>{
    const workspace = identity(req).workspaceId;
    const allowed = workspace===settings.workspace;
    const results = await Promise.all(integrationJobs.map(async kind=>{
      const destination = kind==='sheetsJob'?settings.spreadsheet:settings.telegram;
      if (!allowed||!destination) return {configured:false,verified:false,lastSuccess:null};
      const latest = await Lead.findOne({workspace,[kind+'.destination']:fingerprint(destination),[kind+'.status']:'Completed'})
        .select(kind+'.finishedAt').sort({[kind+'.finishedAt']:-1}).lean();
      return {configured:true,verified:Boolean(latest),lastSuccess:latest?.[kind]?.finishedAt??null};
    }));
    res.json({data:{workspaceId:workspace,sheets:results[0],telegram:results[1]}});
  });
  router.get('/history',async(req,res)=>{
    const {service,page} = z.object({service:z.enum(['sheets','telegram']),page:z.coerce.number().int().min(1).max(10000).default(1)}).parse(req.query);
    const field = services[service];
    const filter = {workspace:identity(req).workspaceId,[field+'.status']:{$exists:true}};
    const limit = 20;
    const [items,total] = await Promise.all([
      Lead.find(filter).select('name '+field).sort({[field+'.startedAt']:-1,_id:-1}).skip((page-1)*limit).limit(limit).lean(),
      Lead.countDocuments(filter),
    ]);
    res.json({data:{total,page,limit,items:items.map(lead=>{
      const job = lead[field]!;
      return {_id:lead._id,name:lead.name,status:job.status,attempts:job.attempts,startedAt:job.startedAt,
        finishedAt:job.finishedAt,message:job.message};
    })}});
  });
  return router;
}
