import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { classify, defaults } from '../../../packages/shared/ai';
import { configSchema } from './middleware/security';
import { Lead, User, Workspace } from './models';
import { localDemoEmail } from './routes/auth';
import { hashPassword } from './services/security';

const fixtures = [
  {name:'Maya Chen',company:'Juniper Yoga',source:'Website',status:'New',days:0,score:93,
    inquiry:'We need a booking portal and class reminders. We have $15,000 approved and can confirm scope this week.',
    service:'Booking portal',budget:'$15,000',next:'Offer two times for a scope call.',draft:'Pending'},
  {name:'Theo Morgan',company:'Bracken Dental',source:'Referral',status:'Contacted',days:2,score:82,followUp:-1,
    inquiry:'Can you link our appointment forms with the CRM? Our current process loses callback requests. Please follow up with an estimate.',
    service:'CRM integration',budget:null,next:'Ask which CRM and appointment platform they use.',draft:'Approved'},
  {name:'Amara Ortiz',company:'Harborlight Studio',source:'Partner',status:'Negotiation',days:8,score:76,followUp:3,
    inquiry:'We have reviewed the automation proposal. Can you confirm support costs before we sign?',
    service:'Workflow automation',budget:null,next:'Send a support breakdown for the proposal.'},
  {name:'Eli Kapoor',company:'Cinder Coffee',source:'Webhook',status:'Qualified',days:4,score:64,followUp:1,
    inquiry:'Could you show us a dashboard that combines web and café orders? Our team will decide next month.',
    service:'Operations dashboard',budget:null,next:'Ask for a sample export and a decision timeline.'},
  {name:'Noor Haddad',company:'Fieldnote Books',source:'Website',status:'Won',days:6,score:85,
    inquiry:'We’ve approved the quote for the order intake form and can start next week.',
    service:'Order intake form',budget:null,next:'Confirm onboarding and kickoff.'},
  {name:'Finn Rivera',company:'Paper Finch',source:'Manual',status:'Lost',days:10,score:31,
    inquiry:'We have paused the project for this quarter. Thanks for sharing the options.',
    service:null,budget:null,next:'Close the opportunity and retain the notes.'},
  {name:'Imani Silva',company:'Tern Design',source:'Website',status:'New',days:0,score:34,
    inquiry:'I’m exploring what a new client intake flow might look like. No budget or start date yet.',
    service:'Client intake',budget:null,next:'Share a short options overview when they are ready.'},
  {name:'Luca Stein',company:'Alder Events',source:'Referral',status:'Contacted',days:11,score:59,
    inquiry:'We’d like fewer manual reminders before event bookings. Our team needs to map the current process first.',
    service:'Booking reminders',budget:null,next:'Ask if the team has finished mapping the process.'},
] as const;

const config = configSchema.parse(process.env);
if (config.NODE_ENV!=='development') throw new Error('Demo seeding is available only in development.');
await mongoose.connect(config.MONGO_URI);
try {
  await Promise.all([User.init(),Lead.init(),Workspace.init()]);
  let user = await User.findOne({email:localDemoEmail});
  if (!user) {
    const workspace = await Workspace.create({name:'LeadFlow Demo',demo:true,aiPreferences:{...defaults,
      services:'Booking portals, CRM integrations, client intake forms, and workflow automation'}});
    try {
      user = await User.create({name:'Demo User',email:localDemoEmail,workspace:workspace._id,
        password:await hashPassword(randomBytes(32).toString('hex'))});
    } catch (error) {
      await Workspace.deleteOne({_id:workspace._id,demo:true});
      throw error;
    }
  }
  if (!(await Workspace.exists({_id:user.workspace,demo:true}))) throw new Error('Reserved demo login is already in use.');
  const reference = Date.now();
  const relative = (days:number) => new Date(reference+86_400_000*days);
  let inserted=0;
  for (const [index,item] of fixtures.entries()) {
    const email = 'demo-lead-'+(index+1)+'@example.test';
    const createdAt = relative(-item.days);
    const followUp = 'followUp' in item ? relative(item.followUp) : null;
    const qualification = {customerName:item.name,company:item.company,email,phone:null,service:item.service,budget:item.budget,
      urgency:null,timeline:null,intent:null,summary:item.inquiry,nextAction:item.next,explanation:'Illustrative score for a fictional portfolio scenario.',
      ratings:{fit:item.score,intent:item.score,urgency:item.score,budget:item.score},weights:defaults.weights,
      score:item.score,classification:classify(item.score),model:'Seeded demo',analyzedAt:createdAt};
    const draft = 'draft' in item ? {subject:'Next steps for '+item.company,body:'Hi '+item.name.split(' ')[0]+',\n\nThanks for reaching out. '+item.next+
      '\n\nLeadFlow Demo',recipient:email,status:item.draft,revision:item.draft==='Approved'?2:1,updatedAt:createdAt} : undefined;
    const result = await Lead.updateOne({workspace:user.workspace,email},{$setOnInsert:{
      workspace:user.workspace,email,name:item.name,company:item.company,inquiry:item.inquiry,status:item.status,source:item.source,
      classification:qualification.classification,qualification,followUp,draft,createdAt,updatedAt:createdAt,
      activity:[{text:'Fictional demo lead seeded',at:createdAt}],
      ...(index===0&&{qualificationJob:{status:'Completed',attempts:1,queuedAt:createdAt,startedAt:createdAt,finishedAt:createdAt}}),
    }},{upsert:true,timestamps:false,runValidators:true});
    inserted += result.upsertedCount;
  }
  console.log('Demo workspace ready. Added '+inserted+' fictional leads.');
} finally {
  await mongoose.disconnect();
}
