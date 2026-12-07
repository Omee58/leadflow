import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from './app';
import { Lead, Session, User, Workspace } from './models';

const origin = 'http://localhost:5173';
const secret = 'test-signing-secret-for-isolated-database-tests';
const app = createApp({APP_ORIGIN:origin,JWT_SECRET:secret,MONGO_URI:'unused',PORT:4000,NODE_ENV:'test',TRUST_PROXY:'0'});
const headers = {Origin:origin,'X-LeadFlow-Request':'1'};
let mongo:MongoMemoryServer|undefined;
beforeAll(async()=>{
  const uri = process.env.LEADFLOW_TEST_MONGO_URI;
  if (!uri) mongo = await MongoMemoryServer.create();
  await mongoose.connect(uri ?? mongo!.getUri(),{dbName:'leadflow_test_'+crypto.randomUUID().replaceAll('-','')});
  await Promise.all([Lead.init(),Session.init(),User.init(),Workspace.init()]);
},120_000);
afterAll(async()=>{
  if (mongoose.connection.readyState===1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await mongo?.stop();
});
const contact = {name:'Alex Rivera',email:'alex@example.test',inquiry:'We need a new booking portal.',company:'Tern Studio'};
async function account(slug:string) {
  const agent = request.agent(app);
  const credentials = {email:slug+'@example.test',password:'test-account-password'};
  const response = await agent.post('/api/auth/register').set(headers).send({...credentials,name:'Workspace Owner',workspace:slug}).expect(201);
  const profile = await agent.get('/api/auth/me').expect(200);
  return {agent,credentials,response,id:profile.body.data.workspace._id as string};
}

describe('Phase 1 CRM',()=>{
  test('requires browser origin and revokes a signed session on logout',async()=>{
    const {agent,credentials,response} = await account('auth');
    expect(response.headers['set-cookie'][0]).toContain('HttpOnly');
    expect(response.headers['set-cookie'][0]).toContain('SameSite=Lax');
    await agent.post('/api/leads').send(contact).expect(403);
    await agent.post('/api/leads').set({...headers,Origin:'https://different.example'}).send(contact).expect(403);
    await agent.post('/api/auth/logout').set(headers).expect(200);
    await request(app).get('/api/auth/me').set('Cookie',response.headers['set-cookie'][0].split(';')[0]).expect(401);
    await agent.post('/api/auth/login').set(headers).send(credentials).expect(200);
    await agent.get('/api/auth/me').expect(200);
  });
  test('isolates CRUD, preserves fields on stage changes, and aggregates scoped records',async()=>{
    const first = await account('first');
    const second = await account('second');
    const response = await first.agent.post('/api/leads').set(headers).send({...contact,source:'Referral',classification:'Hot'}).expect(201);
    const path = '/api/leads/'+response.body.data._id;
    await first.agent.post('/api/leads').set(headers).send({...contact,email:contact.email.toUpperCase()}).expect(409);
    await first.agent.post('/api/leads').set(headers).send({...contact,email:'bad'}).expect(422);
    await second.agent.get(path).expect(404);
    await second.agent.patch(path).set(headers).send({status:'Won'}).expect(404);
    await second.agent.post(path+'/notes').set(headers).send({text:'Cross-tenant'}).expect(404);
    await second.agent.delete(path).set(headers).expect(404);
    const move = await first.agent.patch(path).set(headers).send({status:'Won'}).expect(200);
    expect(move.body.data).toMatchObject({status:'Won',source:'Referral',classification:'Hot',company:'Tern Studio'});
    await first.agent.patch(path).set(headers).send({}).expect(422);
    await first.agent.post(path+'/notes').set(headers).send({text:'Confirmed proposal.'}).expect(200);
    const details = await first.agent.get(path).expect(200);
    expect(details.body.data.notes).toHaveLength(1);
    expect(details.body.data.activity).toHaveLength(3);
    const list = await first.agent.get('/api/leads?q=tern&status=Won&source=Referral&limit=1').expect(200);
    expect(list.body.data.total).toBe(1);
    const dashboard = await first.agent.get('/api/dashboard').expect(200);
    expect(dashboard.body.data.totals).toMatchObject({total:1,won:1,closed:1,hot:1});
    expect(dashboard.body.data.trend.reduce((sum:number,row:{count:number})=>sum+row.count,0)).toBe(1);
    expect((await second.agent.get('/api/dashboard').expect(200)).body.data.totals.total).toBe(0);
    await first.agent.delete(path).set(headers).expect(200);
    await first.agent.get(path).expect(404);
  });
  test('captures publicly, rejects invalid webhook tokens, and deduplicates submissions',async()=>{
    const {agent,id} = await account('capture');
    const capture = '/api/capture/'+id;
    const ingest = '/api/ingest/'+id;
    await request(app).get(capture).expect(200);
    await request(app).post(capture).send(contact).expect(202);
    await request(app).post(capture).send({...contact,inquiry:'Retry'}).expect(202);
    await request(app).post(ingest).send(contact).expect(401);
    const tokenResponse = await agent.post('/api/workspace/ingestion-token').set(headers).expect(200);
    const auth = 'Bearer '+tokenResponse.body.data.token;
    const payload = {...contact,email:'hook@example.test'};
    const one = await request(app).post(ingest).set('Authorization',auth).send(payload).expect(200);
    const two = await request(app).post(ingest).set('Authorization',auth).send(payload).expect(200);
    expect(one.body.data.id).toBe(two.body.data.id);
    await agent.post('/api/workspace/ingestion-token').set(headers).expect(200);
    await request(app).post(ingest).set('Authorization',auth).send(payload).expect(401);
    const list = await agent.get('/api/leads').expect(200);
    expect(list.body.data.total).toBe(2);
    expect(list.body.data.items).toEqual(expect.arrayContaining([
      expect.objectContaining({source:'Website',inquiry:contact.inquiry,createdAt:expect.any(String)}),
      expect.objectContaining({source:'Webhook',createdAt:expect.any(String)}),
    ]));
  });
});

describe('Phase 2 qualification and draft approvals',()=>{
  const aiApp = createApp({APP_ORIGIN:origin,JWT_SECRET:secret,MONGO_URI:'unused',PORT:4000,NODE_ENV:'test',TRUST_PROXY:'0',
    GEMINI_API_KEY:'mock-only-key',GEMINI_MODEL:'gemini-3.8-flash'});
  const mockResult = (value:unknown) => new Response(JSON.stringify({candidates:[{finishReason:'STOP',
    content:{parts:[{text:JSON.stringify(value)}]}}]}),{headers:{'content-type':'application/json'}});
  const qualify = (id:string) => '/api/ai/leads/'+id+'/qualify';
  const draftPath = (id:string) => '/api/ai/leads/'+id+'/draft';
  async function aiAccount(slug:string) {
    const agent = request.agent(aiApp);
    await agent.post('/api/auth/register').set(headers).send({email:slug+'@example.test',password:'test-account-password',
      name:'Workspace Owner',workspace:slug}).expect(201);
    return agent;
  }
  test('validates qualification, strips unsupported facts, and keeps classification in sync with overrides',async()=>{
    const agent = await aiAccount('ai-evaluation');
    const other = await aiAccount('ai-evaluation-other');
    const created = await agent.post('/api/leads').set(headers).send(contact).expect(201);
    const id = created.body.data._id;
    const mock = vi.spyOn(globalThis,'fetch');
    try {
      await other.post(qualify(id)).set(headers).expect(404);
      expect(mock).not.toHaveBeenCalled();
      mock.mockResolvedValueOnce(mockResult({score:99}));
      await agent.post(qualify(id)).set(headers).expect(502);
      expect((await agent.get('/api/leads/'+id).expect(200)).body.data.qualification).toBeUndefined();
      const settings = {services:'Booking portals',tone:'Friendly',signature:'Tern team',weights:{fit:100,intent:0,urgency:0,budget:0}};
      await agent.put('/api/ai/settings').set(headers).send({...settings,weights:{...settings.weights,intent:1}}).expect(422);
      await agent.put('/api/ai/settings').set(headers).send(settings).expect(200);
      mock.mockResolvedValueOnce(mockResult({customerName:'Wrong name',company:null,email:'wrong@example.test',phone:'555-555-5000',
        service:'booking portal',budget:'$20,000',urgency:null,timeline:null,intent:null,
        summary:'The inquiry requests a booking portal.',nextAction:'Ask about requirements.',explanation:'Direct service fit.',
        ratings:{fit:75,intent:80,urgency:0,budget:0}}));
      const result = await agent.post(qualify(id)).set(headers).expect(200);
      expect(result.body.data).toMatchObject({classification:'Hot',qualification:{
        score:75,customerName:contact.name,email:contact.email,phone:null,budget:null,service:'booking portal',
      }});
      const settingsResult = await agent.get('/api/ai/settings').expect(200);
      expect(JSON.stringify(settingsResult.body)).not.toContain('mock-only-key');
      expect((await other.get('/api/ai/settings').expect(200)).body.data.preferences.services).toBe('');
      await agent.patch('/api/leads/'+id).set(headers).send({classification:'Cold'}).expect(409);
      await agent.put('/api/ai/leads/'+id+'/score').set(headers).send({score:39,reason:'Outside our budget'}).expect(200);
      expect((await agent.get('/api/dashboard').expect(200)).body.data.totals.cold).toBe(1);
      const restored = await agent.put('/api/ai/leads/'+id+'/score').set(headers).send({score:null}).expect(200);
      expect(restored.body.data.classification).toBe('Hot');
      expect(restored.body.data.scoreOverride).toBeUndefined();
      const {agent:withoutKey} = await account('ai-unconfigured');
      const noKeyLead = await withoutKey.post('/api/leads').set(headers).send(contact).expect(201);
      await withoutKey.post(qualify(noKeyLead.body.data._id)).set(headers).expect(503);
      expect(mock).toHaveBeenCalledTimes(2);
    } finally {mock.mockRestore();}
  });
  test('scopes the approval list and enforces revisions, recipient matching and final decisions',async()=>{
    const agent = await aiAccount('ai-drafts');
    const other = await aiAccount('ai-drafts-other');
    const created = await agent.post('/api/leads').set(headers).send(contact).expect(201);
    const id = created.body.data._id;
    const path = draftPath(id);
    const review = (body:object) => agent.patch(path).set(headers).send(body);
    const mock = vi.spyOn(globalThis,'fetch').mockImplementation(async()=>mockResult({subject:'Booking portal inquiry',body:'Could we schedule a discovery call?'}));
    try {
      await agent.post(path).set(headers).send({revision:null}).expect(200);
      expect((await other.get('/api/ai/approvals').expect(200)).body.data.total).toBe(0);
      await other.patch(path).set(headers).send({revision:1,action:'reject'}).expect(404);
      expect((await agent.get('/api/dashboard').expect(200)).body.data.pendingApprovals).toBe(1);
      const email = {subject:'Booking portal',body:'Could we discuss your needs this week?'};
      await review({revision:1,action:'edit',...email}).expect(200);
      await review({revision:1,action:'approve',...email}).expect(409);
      await agent.patch('/api/leads/'+id).set(headers).send({email:'updated@example.test'}).expect(200);
      await review({revision:2,action:'approve',...email}).expect(409);
      await review({revision:2,action:'reject'}).expect(200);
      const regenerate = await agent.post(path).set(headers).send({revision:3}).expect(200);
      expect(regenerate.body.data).toMatchObject({status:'Pending',revision:4,recipient:'updated@example.test'});
      const outcomes = await Promise.all([review({revision:4,action:'approve',...email}),review({revision:4,action:'approve',...email})]);
      expect(outcomes.map(result=>result.status).sort()).toEqual([200,409]);
      await agent.post(path).set(headers).send({revision:5}).expect(409);
      expect((await agent.get('/api/ai/approvals?status=Approved').expect(200)).body.data.items[0].draft).toMatchObject({
        ...email,status:'Approved',revision:5,recipient:'updated@example.test',
      });
      expect((await agent.get('/api/dashboard').expect(200)).body.data.pendingApprovals).toBe(0);
      expect(mock).toHaveBeenCalledTimes(2);
    } finally {mock.mockRestore();}
  });
});

test('Gmail binds OAuth to a session and sends an approved revision at most once',async()=>{
  const gmailApp = createApp({APP_ORIGIN:origin,JWT_SECRET:secret,MONGO_URI:'unused',PORT:4000,NODE_ENV:'test',TRUST_PROXY:'0',
    GOOGLE_CLIENT_ID:'test-client',GOOGLE_CLIENT_SECRET:'test-secret',INTEGRATION_ENCRYPTION_KEY:'ab'.repeat(32)});
  const agent = request.agent(gmailApp);
  const signup = {name:'Gmail Owner',workspace:'Gmail Tests',password:'test-account-password'};
  await agent.post('/api/auth/register').set(headers).send({...signup,email:'gmail-owner@example.test'}).expect(201);
  const other = request.agent(gmailApp);
  await other.post('/api/auth/register').set(headers).send({...signup,email:'second-gmail-owner@example.test'}).expect(201);
  const options = await agent.post('/api/gmail/connect').set(headers).expect(200);
  const authorization = new URL(options.body.data.url);
  const state = authorization.searchParams.get('state');
  const callback = '/api/gmail/callback?code=fake-code&state='+encodeURIComponent(state!);
  const originalCookie = options.headers['set-cookie'][0].split(';')[0];
  const otherSession = await other.post('/api/auth/login').set(headers).send({email:'second-gmail-owner@example.test',password:signup.password}).expect(200);
  const mock = vi.spyOn(globalThis,'fetch');
  try {
    const invalid = await request(gmailApp).get(callback).set('Cookie',otherSession.headers['set-cookie'][0].split(';')[0]+'; '+originalCookie).expect(303);
    expect(invalid.headers.location).toContain('gmail=invalid');
    expect(mock).not.toHaveBeenCalled();
    mock.mockResolvedValueOnce(Response.json({access_token:'token',refresh_token:'secret-refresh',
      scope:'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/userinfo.email'}));
    mock.mockResolvedValueOnce(Response.json({email:'sender@example.test',verified_email:true}));
    const connected = await agent.get(callback).expect(303);
    expect(connected.headers.location).toContain('gmail=connected');
    const profile = await agent.get('/api/auth/me').expect(200);
    const stored = await Workspace.findById(profile.body.data.workspace._id).select('+gmail.refreshToken').lean();
    expect(stored?.gmail?.refreshToken).toBeTruthy();
    expect(stored?.gmail?.refreshToken).not.toContain('secret-refresh');
    expect(JSON.stringify((await agent.get('/api/gmail/status').expect(200)).body)).not.toContain('refreshToken');
    const created = await agent.post('/api/leads').set(headers).send(contact).expect(201);
    const id = created.body.data._id;
    const send = '/api/gmail/leads/'+id+'/send';
    const draft = {subject:'Booking inquiry',body:'Are you free Tuesday?',recipient:contact.email,revision:2,status:'Pending',updatedAt:new Date()};
    await Lead.updateOne({_id:id},{$set:{draft}});
    await agent.post(send).set(headers).send({revision:2}).expect(409);
    await other.post(send).set(headers).send({revision:2}).expect(404);
    await Lead.updateOne({_id:id},{$set:{'draft.status':'Approved'}});
    let sendCount=0;
    mock.mockImplementation(async(input,init)=>{
      if (String(input).endsWith('/token')) return Response.json({access_token:'fresh'});
      sendCount++;
      const raw = Buffer.from(JSON.parse(String(init?.body)).raw,'base64url').toString();
      expect(raw).toContain('To: '+contact.email);
      return Response.json({id:'gmail-message'});
    });
    const requests = await Promise.all([agent.post(send).set(headers).send({revision:2}),agent.post(send).set(headers).send({revision:2})]);
    expect(requests.map(result=>result.status).sort()).toEqual([200,409]);
    expect(sendCount).toBe(1);
    await agent.post(send).set(headers).send({revision:2}).expect(409);
    const approved = await agent.get('/api/ai/approvals?status=Approved').expect(200);
    expect(approved.body.data.items[0].draft.delivery.status).toBe('Sent');

    const next = await agent.post('/api/leads').set(headers).send({...contact,email:'other@example.test'}).expect(201);
    const nextId = next.body.data._id;
    await Lead.updateOne({_id:nextId},{$set:{draft:{...draft,status:'Approved',recipient:'other@example.test'}}});
    mock.mockImplementation(async(input)=>{
      if (String(input).endsWith('/token')) return Response.json({access_token:'fresh'});
      throw new TypeError('Network interrupted');
    });
    const nextSend = '/api/gmail/leads/'+nextId+'/send';
    await agent.post(nextSend).set(headers).send({revision:2}).expect(502);
    const warning = await agent.get('/api/leads/'+nextId).expect(200);
    expect(warning.body.data.draft.delivery.status).toBe('Unconfirmed');
    await agent.post(nextSend).set(headers).send({revision:2}).expect(409);
  } finally {mock.mockRestore();}
});

test('opted-in inbound leads are qualified once, retry transient failures, and never receive automatic drafts',async()=>{
  const {agent,id} = await account('worker');
  const {agent:other,id:otherId} = await account('worker-other');
  const {processQualification} = await import('./services/qualification-worker');
  const settings = await agent.get('/api/ai/settings').expect(200);
  await agent.put('/api/ai/settings').set(headers).send({...settings.body.data.preferences,autoQualify:true}).expect(200);
  await request(app).post('/api/capture/'+otherId).send(contact).expect(202);
  await request(app).post('/api/capture/'+id).send(contact).expect(202);
  await request(app).post('/api/capture/'+id).send(contact).expect(202);
  const {token} = (await agent.post('/api/workspace/ingestion-token').set(headers).expect(200)).body.data;
  const webhook = {...contact,email:'worker-hook@example.test'};
  await request(app).post('/api/ingest/'+id).set('Authorization','Bearer '+token).send(webhook).expect(200);
  await agent.post('/api/leads').set(headers).send({...contact,email:'worker-manual@example.test'}).expect(201);
  const config = {APP_ORIGIN:origin,JWT_SECRET:secret,MONGO_URI:'unused',PORT:4000,NODE_ENV:'test',TRUST_PROXY:'0' as const,GEMINI_API_KEY:'fake'};
  const result = {customerName:contact.name,company:contact.company,email:contact.email,phone:null,service:'booking portal',
    budget:null,urgency:null,timeline:null,intent:null,summary:'Booking portal request',nextAction:'Ask about timing',
    explanation:'Clear inquiry',ratings:{fit:0,intent:75,urgency:0,budget:0}};
  const mock = vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({candidates:[{finishReason:'STOP',
    content:{parts:[{text:JSON.stringify(result)}]}}]}));
  try {
    mock.mockRejectedValueOnce(new TypeError('temporary failure'));
    const claims = await Promise.all([processQualification(config),processQualification(config),processQualification(config)]);
    expect(claims.filter(Boolean)).toHaveLength(2);
    expect(mock).toHaveBeenCalledTimes(2);
    const queued = await Lead.findOne({workspace:id,'qualificationJob.status':'Queued'}).lean();
    expect(queued?.qualificationJob?.attempts).toBe(1);
    await Lead.updateOne({_id:queued?._id},{$set:{'qualificationJob.availableAt':new Date(0)}},{timestamps:false});
    expect(await processQualification(config)).toBe(true);
    expect(await processQualification(config)).toBe(false);
    expect(mock).toHaveBeenCalledTimes(3);
    const leads = await Lead.find({workspace:id}).lean();
    expect(leads.filter(lead=>lead.qualificationJob?.status==='Completed')).toHaveLength(2);
    expect(leads.every(lead=>!lead.draft)).toBe(true);
    expect((await agent.get('/api/ai/approvals').expect(200)).body.data.total).toBe(0);
    const otherLead = (await other.get('/api/leads').expect(200)).body.data.items[0];
    expect(otherLead.qualificationJob).toBeUndefined();
  } finally {mock.mockRestore();}
});

test('shows due follow-ups and qualification history only to the owning workspace',async()=>{
  const {agent,id:workspace} = await account('operations');
  const {agent:other} = await account('operations-other');
  const past = new Date(Date.now()-86_400_000).toISOString();
  const future = new Date(Date.now()+86_400_000).toISOString();
  const created = await agent.post('/api/leads').set(headers).send({...contact,followUp:past}).expect(201);
  const id = created.body.data._id;
  await agent.post('/api/leads').set(headers).send({...contact,email:'future@example.test',followUp:future}).expect(201);
  await agent.post('/api/leads').set(headers).send({...contact,email:'closed@example.test',followUp:past,status:'Won'}).expect(201);
  const due = await agent.get('/api/operations/follow-ups').expect(200);
  expect(due.body.data.items.map((item:{_id:string})=>item._id)).toEqual([id]);
  expect((await agent.get('/api/operations/follow-ups?when=upcoming').expect(200)).body.data.total).toBe(1);
  expect((await other.get('/api/operations/follow-ups').expect(200)).body.data.total).toBe(0);
  const completion = '/api/operations/follow-ups/'+id+'/complete';
  await other.post(completion).set(headers).send({scheduledFor:past}).expect(404);
  await agent.post(completion).set(headers).send({scheduledFor:future}).expect(409);
  await Lead.updateOne({_id:id,workspace},{$set:{qualificationJob:{status:'Failed',attempts:3,
    queuedAt:new Date(past),startedAt:new Date(past),finishedAt:new Date(),message:'Retries exhausted'}}});
  const history = await agent.get('/api/operations/qualifications?status=Failed').expect(200);
  expect(history.body.data.items).toEqual([expect.objectContaining({_id:id,
    qualificationJob:expect.objectContaining({status:'Failed',attempts:3,queuedAt:past,message:'Retries exhausted'})})]);
  expect((await agent.get('/api/operations/qualifications?status=Completed').expect(200)).body.data.total).toBe(0);
  expect((await other.get('/api/operations/qualifications').expect(200)).body.data.total).toBe(0);
  const overview = await agent.get('/api/dashboard').expect(200);
  expect(overview.body.data).toMatchObject({dueFollowUpCount:1,automation:{completed:0,failed:1}});
  await agent.post(completion).set(headers).send({scheduledFor:past}).expect(200);
  await agent.post(completion).set(headers).send({scheduledFor:past}).expect(409);
  const lead = await agent.get('/api/leads/'+id).expect(200);
  expect(lead.body.data.followUp).toBeNull();
  expect(lead.body.data.activity.at(-1).text).toBe('Follow-up completed');
  expect((await agent.get('/api/dashboard').expect(200)).body.data.dueFollowUpCount).toBe(0);
});

test('Sheets retries use the same row and uncertain Telegram sends are never repeated',async()=>{
  const {mkdtemp,writeFile,rm} = await import('node:fs/promises');
  const {generateKeyPairSync} = await import('node:crypto');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const {processOutbound} = await import('./services/outbound-worker');
  const {processQualification} = await import('./services/qualification-worker');
  const folder = await mkdtemp(join(tmpdir(),'leadflow-sheets-'));
  const file = join(folder,'mock-service-account.json');
  const key = generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'});
  await writeFile(file,JSON.stringify({client_email:'service@example.test',private_key:key}),{mode:0o600});
  const {agent,id,credentials} = await account('outbound');
  const config = {APP_ORIGIN:origin,JWT_SECRET:secret,MONGO_URI:'unused',PORT:4000,NODE_ENV:'test',TRUST_PROXY:'0' as const,
    GEMINI_API_KEY:'fake',OUTBOUND_WORKSPACE_ID:id,SHEETS_SPREADSHEET_ID:'test_sheet',SHEETS_SERVICE_ACCOUNT_FILE:file,
    TELEGRAM_BOT_TOKEN:'123:fake',TELEGRAM_CHAT_ID:'123456'};
  const outbound = createApp(config);
  const connected = request.agent(outbound);
  await connected.post('/api/auth/login').set(headers).send(credentials).expect(200);
  const {credentials:otherCredentials} = await account('outbound-other');
  const other = request.agent(outbound);
  await other.post('/api/auth/login').set(headers).send(otherCredentials).expect(200);
  const pref = (await agent.get('/api/ai/settings').expect(200)).body.data.preferences;
  await agent.put('/api/ai/settings').set(headers).send({...pref,services:'booking portal',autoQualify:true}).expect(200);
  await request(app).post('/api/capture/'+id).send(contact).expect(202);
  const rows:string[] = [];
  let alerts = 0;
  const mock = vi.spyOn(globalThis,'fetch').mockImplementation(async(input,init)=>{
    const url = String(input);
    if (url.includes('generativelanguage.googleapis.com')) return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({
      customerName:contact.name,company:contact.company,email:contact.email,phone:null,service:'booking portal',budget:null,
      urgency:null,timeline:null,intent:null,summary:'Booking portal request',nextAction:'Ask for availability',explanation:'High score',
      ratings:{fit:100,intent:100,urgency:100,budget:100},
    })}]}}]});
    if (url.includes('oauth2.googleapis.com')) return Response.json({access_token:'test-access'});
    if (url.includes('sheets.googleapis.com')) {
      if (!init?.method) return Response.json({});
      rows.push(url);
      expect(init?.method).toBe('PUT');
      expect(url).toContain('valueInputOption=RAW');
      return rows.length===1?new Response(null,{status:503}):Response.json({updatedRows:1});
    }
    if (url.includes('api.telegram.org')) {
      alerts++;
      expect(String(init?.body)).not.toContain(contact.email);
      throw new TypeError('mock transport timeout');
    }
    throw new Error('Unexpected destination');
  });
  try {
    expect(await processQualification(config)).toBe(true);
    const pending = await Lead.findOne({workspace:id}).lean();
    expect(pending?.sheetsJob?.status).toBe('Queued');
    expect(pending?.telegramJob?.status).toBe('Queued');
    expect(pending?.draft).toBeUndefined();
    await Promise.all([processOutbound(config,'sheetsJob'),processOutbound(config,'sheetsJob'),processOutbound(config,'telegramJob')]);
    expect(rows).toHaveLength(1);
    expect(alerts).toBe(1);
    await Lead.updateOne({_id:pending?._id},{$set:{'sheetsJob.availableAt':new Date(0)}},{timestamps:false});
    await processOutbound(config,'sheetsJob');
    await processOutbound(config,'telegramJob');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toBe(rows[1]);
    expect(alerts).toBe(1);
    const status = (await connected.get('/api/outbound/status').expect(200)).body.data;
    expect(status.sheets).toMatchObject({configured:true,verified:true});
    expect(status.telegram).toMatchObject({configured:true,verified:false});
    expect((await other.get('/api/outbound/status').expect(200)).body.data.sheets.configured).toBe(false);
    expect((await other.get('/api/outbound/history?service=sheets').expect(200)).body.data.total).toBe(0);
    const history = (await connected.get('/api/outbound/history?service=telegram').expect(200)).body.data;
    expect(history.items[0]).toMatchObject({status:'Unconfirmed',attempts:1});
    expect(JSON.stringify(history)).not.toContain('123456');
  } finally {
    mock.mockRestore();
    await rm(folder,{recursive:true,force:true});
  }
});

test('local demo access is isolated and cannot call external providers',async()=>{
  const seeded = await Workspace.create({name:'Fictional Demo',demo:true});
  await User.create({email:'leadflow-demo@example.test',name:'Demo User',workspace:seeded._id,password:'unused'});
  const config = {APP_ORIGIN:origin,JWT_SECRET:secret,MONGO_URI:'unused',PORT:4000,NODE_ENV:'development',
    TRUST_PROXY:'0' as const,GEMINI_API_KEY:'test-gemini',GOOGLE_CLIENT_ID:'test-client',
    GOOGLE_CLIENT_SECRET:'test-secret',INTEGRATION_ENCRYPTION_KEY:'ab'.repeat(32)};
  await request(createApp({...config,NODE_ENV:'production'})).post('/api/auth/demo').set(headers).expect(404);
  const devApp = createApp(config);
  const visitor = request.agent(devApp);
  await visitor.post('/api/auth/demo').set(headers).expect(200);
  expect((await visitor.get('/api/auth/me').expect(200)).body.data.workspace.demo).toBe(true);
  const lead = (await visitor.post('/api/leads').set(headers).send(contact).expect(201)).body.data;
  const {agent} = await account('demo-isolation');
  await agent.get('/api/leads/'+lead._id).expect(404);
  const mock = vi.spyOn(globalThis,'fetch');
  try {
    await visitor.post('/api/ai/leads/'+lead._id+'/qualify').set(headers).expect(403);
    await visitor.post('/api/ai/leads/'+lead._id+'/draft').set(headers).send({revision:null}).expect(403);
    await visitor.post('/api/gmail/connect').set(headers).expect(403);
    await visitor.post('/api/GMAIL/leads/'+lead._id+'/send/').set(headers).send({revision:1}).expect(403);
    await visitor.put('/api/ai/settings').set(headers).send({autoQualify:true}).expect(403);
    await visitor.post('/api/workspace/ingestion-token').set(headers).expect(403);
    await request(devApp).post('/api/capture/'+seeded._id).send(contact).expect(403);
    expect(mock).not.toHaveBeenCalled();
  } finally {mock.mockRestore();}
});
