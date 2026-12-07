import { z } from 'zod';

const bounded = (max:number) => z.string().trim().min(1).max(max);
const percent = z.number().int().min(0).max(100);
export const rubric = z.object({fit:percent, intent:percent, urgency:percent, budget:percent});
export const preferences = z.object({
  autoQualify:z.boolean().default(false),
  services:z.string().trim().max(1000),
  tone:z.enum(['Consultative','Concise','Friendly']),
  signature:z.string().trim().max(160),
  weights:rubric.refine(values=>Object.values(values).reduce((sum,value)=>sum+value,0)===100,'Rubric weights must add up to 100.'),
});
export const defaults:Preferences = {
  autoQualify:false,services:'',tone:'Consultative',signature:'',weights:{fit:35,intent:30,urgency:20,budget:15},
};
export type Preferences = z.infer<typeof preferences>;
export const evaluation = z.object({
  customerName:bounded(120).nullable(),company:bounded(120).nullable(),
  email:z.email().max(254).nullable(),phone:bounded(50).nullable(),
  service:bounded(200).nullable(),budget:bounded(200).nullable(),
  urgency:bounded(200).nullable(),timeline:bounded(200).nullable(),intent:bounded(300).nullable(),
  summary:bounded(1000),nextAction:bounded(500),explanation:bounded(1000),
  ratings:rubric,
});
export const scoreOverride = z.object({
  score:percent.nullable(),reason:bounded(500).optional(),
}).refine(data=>data.score===null||Boolean(data.reason),'Provide a reason for the score override.');
export const classify = (score:number) => score>=75?'Hot':score>=40?'Warm':'Cold';
export function weightedScore(ratings:Preferences['weights'],weights:Preferences['weights']) {
  return Math.round((ratings.fit*weights.fit+ratings.intent*weights.intent+
    ratings.urgency*weights.urgency+ratings.budget*weights.budget)/100);
}
export type Qualification = z.infer<typeof evaluation> & {
  score:number; classification:ReturnType<typeof classify>; model:string; analyzedAt:string; weights:Preferences['weights'];
};
export const emailDraft = z.object({subject:bounded(180).regex(/^[^\r\n]+$/,'Subject must fit on one line.'),body:bounded(6000)});
export const draftRevision = z.number().int().min(1);
export const draftCommand = z.discriminatedUnion('action',[
  emailDraft.extend({action:z.literal('edit'),revision:draftRevision}),
  emailDraft.extend({action:z.literal('approve'),revision:draftRevision}),
  z.object({action:z.literal('reject'),revision:draftRevision}),
]);
export const draftStatuses = ['Pending','Approved','Rejected'] as const;
export type Draft = z.infer<typeof emailDraft> & {
  delivery?:{status:'Sending'|'Sent'|'Unconfirmed';attemptedAt:string;sentAt?:string};
  revision:number;status:typeof draftStatuses[number];recipient:string; updatedAt:string;
};
export type ApprovalItem = {_id:string;name:string;company:string;draft:Draft};
