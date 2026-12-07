import { z } from 'zod';
import type { Qualification, Draft } from './ai';
import type { QualificationJob, FollowUp } from './operations';

import { stages, sources } from './options';
export { stages, sources } from './options';

const leadFields = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.email().trim().toLowerCase().max(254),
  company: z.string().trim().max(120),
  inquiry: z.string().trim().min(1).max(4000),
  source: z.enum(sources),
  status: z.enum(stages),
  classification: z.enum(['Hot', 'Warm', 'Cold']).nullable(),
  followUp: z.iso.datetime().nullable(),
});
export const leadInput = leadFields.extend({
  company: leadFields.shape.company.default(''),
  source: leadFields.shape.source.default('Manual'),
  status: leadFields.shape.status.default('New'),
  classification: leadFields.shape.classification.default(null),
  followUp: leadFields.shape.followUp.default(null),
});
export const leadPatch = leadFields.partial().refine(data=>Object.keys(data).length>0,'Provide a change.');
export const captureInput = leadInput.pick({name:true,email:true,company:true,inquiry:true});
export type LeadInput = z.infer<typeof leadInput>;
export type Lead = Omit<LeadInput,'followUp'> & {
  _id: string; followUp: string | null; createdAt: string;
  qualificationJob?: QualificationJob;
  qualification?: Qualification; scoreOverride?: {score:number;reason:string}; draft?: Draft;
  notes: {text:string; at:string}[]; activity: {text:string; at:string}[];
};
export type Dashboard = {
  pendingApprovals:number;
  totals: {total:number; new:number; hot:number; warm:number; cold:number; won:number; closed:number};
  sources: {name:string; count:number}[];
  trend: {day:string; count:number}[];
  recent: Lead[];
  upcoming: Lead[];
  dueFollowUps: FollowUp[];
  dueFollowUpCount: number;
  automation: {completed:number;failed:number};
};
