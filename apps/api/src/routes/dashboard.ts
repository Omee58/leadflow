import { Router } from 'express';
import { Types } from 'mongoose';
import type { Dashboard } from '../../../../packages/shared/index';
import { Lead } from '../models';
import { identity } from '../middleware/security';

export const dashboardRoutes = Router();
dashboardRoutes.get('/',async (req,res) => {
  const workspace = new Types.ObjectId(identity(req).workspaceId);
  const now = new Date();
  const due = {followUp:{$type:'date',$lte:now},status:{$nin:['Won','Lost']}};
  const start = new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-13));
  const [result] = await Lead.aggregate<Omit<Dashboard,'totals'|'automation'> & {totals:Dashboard['totals'][];approvals:{count:number}[];dueCount:{count:number}[];runs:{_id:string;count:number}[]}>([
    {$match:{workspace}},
    {$facet:{
      totals:[{$group:{_id:null,total:{$sum:1},
        new:{$sum:{$cond:[{$eq:['$status','New']},1,0]}},
        hot:{$sum:{$cond:[{$eq:['$classification','Hot']},1,0]}},
        warm:{$sum:{$cond:[{$eq:['$classification','Warm']},1,0]}},
        cold:{$sum:{$cond:[{$eq:['$classification','Cold']},1,0]}},
        won:{$sum:{$cond:[{$eq:['$status','Won']},1,0]}},
        closed:{$sum:{$cond:[{$in:['$status',['Won','Lost']]},1,0]}},
      }},{$project:{_id:0}}],
      dueFollowUps:[{$match:due},{$sort:{followUp:1,_id:1}},{$limit:5},{$project:{name:1,company:1,followUp:1}}],
      dueCount:[{$match:due},{$count:'count'}],
      runs:[{$match:{'qualificationJob.status':{$in:['Completed','Failed']}}},{$group:{_id:'$qualificationJob.status',count:{$sum:1}}}],
      approvals:[{$match:{'draft.status':'Pending'}},{$count:'count'}],
      sources:[{$group:{_id:'$source',count:{$sum:1}}},{$project:{_id:0,name:'$_id',count:1}},{$sort:{count:-1,name:1}}],
      trend:[{$match:{createdAt:{$gte:start}}},{$group:{_id:{$dateToString:{date:'$createdAt',format:'%Y-%m-%d'}},count:{$sum:1}}},
        {$project:{_id:0,day:'$_id',count:1}}],
      recent:[{$sort:{createdAt:-1,_id:-1}},{$limit:5},{$project:{notes:0,activity:0,workspace:0,qualification:0,scoreOverride:0,draft:0,sheetsJob:0,telegramJob:0}}],
      upcoming:[{$match:{followUp:{$gt:now},status:{$nin:['Won','Lost']}}},{$sort:{followUp:1,_id:1}},{$limit:5},
        {$project:{notes:0,activity:0,workspace:0,qualification:0,scoreOverride:0,draft:0,sheetsJob:0,telegramJob:0}}],
    }},
  ]);
  const counts = new Map(result.trend.map(row=>[row.day,row.count]));
  const trend = Array.from({length:14},(_,index)=>{
    const day = new Date(start.getTime()+index*86400000).toISOString().slice(0,10);
    return {day,count:counts.get(day) ?? 0};
  });
  const {approvals,totals,dueCount,runs,...detail} = result;
  const automation = {completed:runs.find(run=>run._id==='Completed')?.count??0,failed:runs.find(run=>run._id==='Failed')?.count??0};
  res.json({data:{...detail,trend,automation,dueFollowUpCount:dueCount[0]?.count??0,pendingApprovals:approvals[0]?.count??0,totals:totals[0] ?? {total:0,new:0,hot:0,warm:0,cold:0,won:0,closed:0}}});
});
