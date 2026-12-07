import { Schema, model } from 'mongoose';
import type { Draft, Preferences, Qualification } from '../../../../packages/shared/ai';
import { qualificationStatuses } from '../../../../packages/shared/operations';
import { stages, sources } from '../../../../packages/shared/index';

export const Workspace = model('Workspace', new Schema({
  name: {type:String, required:true}, demo:Boolean, ingestionHash:String, aiPreferences:{type:Schema.Types.Mixed},
  gmail:{type:new Schema({email:String,refreshToken:{type:String,select:false},connectedAt:Date,lastSentAt:Date},{_id:false}),default:undefined},
}));
export const User = model('User', new Schema({
  name: {type:String, required:true},
  email: {type:String, required:true, unique:true},
  password: {type:String, required:true, select:false},
  workspace: {type:Schema.Types.ObjectId, required:true},
}));
export const Session = model('Session', new Schema({
  user:{type:Schema.Types.ObjectId, required:true},
  expiresAt:{type:Date, required:true, expires:0},
}));
const event = new Schema({text:{type:String,required:true}, at:{type:Date, default:Date.now}}, {_id:false});
const draft = new Schema({
  subject:{type:String,required:true},body:{type:String,required:true},
  recipient:{type:String,required:true},revision:{type:Number,required:true},
  status:{type:String,enum:['Pending','Approved','Rejected'],required:true},
  updatedAt:{type:Date,required:true},
  delivery:{type:new Schema({status:{type:String,enum:['Sending','Sent','Unconfirmed']},attemptedAt:Date,sentAt:Date},{_id:false}),default:undefined},
},{_id:false});
const outboundJob = new Schema({
  status:{type:String,enum:['Queued','Running','Completed','Failed','Unconfirmed'],required:true},
  destination:{type:String,required:true},attempts:{type:Number,required:true},
  availableAt:Date,startedAt:Date,finishedAt:Date,message:String,row:Number,
},{_id:false});
export const SheetCounter = model('SheetCounter',new Schema({_id:String,row:{type:Number,required:true}}));
const lead = new Schema({
  sheetsJob:{type:outboundJob,default:undefined},
  telegramJob:{type:outboundJob,default:undefined},
  workspace:{type:Schema.Types.ObjectId,required:true},
  name:{type:String,required:true}, email:{type:String,required:true}, company:String,
  inquiry:{type:String,required:true}, source:{type:String,enum:sources}, status:{type:String,enum:stages},
  classification:{type:String,enum:['Hot','Warm','Cold'],default:null},
  qualification:Schema.Types.Mixed,
  qualificationJob:{type:new Schema({
    status:{type:String,enum:qualificationStatuses,required:true},
    availableAt:Date,queuedAt:Date,startedAt:Date,finishedAt:Date,attempts:{type:Number,required:true},message:String,
  },{_id:false}),default:undefined},
  scoreOverride:{type:new Schema({score:Number,reason:String},{_id:false}),default:undefined},
  draft,
  followUp:{type:Date,default:null}, notes:[event], activity:[event],
}, {timestamps:true});
lead.index({workspace:1,'sheetsJob.status':1,'sheetsJob.availableAt':1});
lead.index({workspace:1,'telegramJob.status':1,'telegramJob.availableAt':1});
lead.index({workspace:1,email:1},{unique:true});
lead.index({workspace:1,status:1,createdAt:-1});
lead.index({workspace:1,followUp:1});
lead.index({workspace:1,createdAt:-1});
lead.index({workspace:1,'qualificationJob.queuedAt':-1});
lead.index({'qualificationJob.status':1,'qualificationJob.availableAt':1});
lead.index({workspace:1,'draft.status':1,'draft.updatedAt':-1});
export type AiLeadFields = {qualification?:Qualification;draft?:Draft;scoreOverride?:{score:number;reason:string}};
export type AiWorkspaceFields = {aiPreferences?:Preferences};
export const Lead = model('Lead', lead);
