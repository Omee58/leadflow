import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { draftRevision } from '../../../../packages/shared/ai';
import { cookieOptions, HttpError, identity, type Config } from '../middleware/security';
import { Lead, Workspace } from '../models';
import { decryptToken, emailScope, encryptToken, gmailMessage, googleSettings, googleToken, senderEmail, sendScope } from '../services/gmail';

const nonceCookie = 'leadflow_gmail_oauth';
const stateClaims = z.object({sid:z.string(),workspace:z.string(),challenge:z.string()});
export function gmailRoutes(config:Config) {
  const router = Router();
  const settings = googleSettings(config);
  const options = {...cookieOptions(config),path:'/api/gmail/callback'};
  router.get('/status',async(req,res)=>{
    const workspace = await Workspace.findById(identity(req).workspaceId).select('gmail').lean();
    const gmail = workspace?.gmail;
    res.json({data:{configured:Boolean(settings),connected:Boolean(settings&&gmail?.email),email:gmail?.email??null,lastSentAt:gmail?.lastSentAt??null}});
  });
  router.post('/connect',async(req,res)=>{
    if (!settings) throw new HttpError(503,'Configure Google OAuth and the integration encryption key on the API server.');
    const {sessionId,workspaceId} = identity(req);
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const state = jwt.sign({sid:sessionId,workspace:workspaceId,challenge},config.JWT_SECRET,
      {expiresIn:'10m',audience:'gmail-oauth'});
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({client_id:settings.id,redirect_uri:settings.redirect,response_type:'code',
      access_type:'offline',prompt:'consent',scope:sendScope+' '+emailScope,state,code_challenge_method:'S256',
      code_challenge:challenge}).toString();
    res.cookie(nonceCookie,verifier,{...options,maxAge:600_000}).json({data:{url:url.href}});
  });
  router.get('/callback',async(req,res)=>{
    res.clearCookie(nonceCookie,options);
    const redirect = (outcome:string) => res.redirect(303,'/settings?gmail='+outcome);
    if (!settings) {redirect('unconfigured');return;}
    try {
      const state = stateClaims.parse(jwt.verify(z.string().parse(req.query.state),config.JWT_SECRET,
        {algorithms:['HS256'],audience:'gmail-oauth'}));
      const {sessionId,workspaceId} = identity(req);
      const verifier = req.cookies[nonceCookie];
      const challenge = typeof verifier==='string' ? createHash('sha256').update(verifier).digest('base64url') : '';
      if (challenge.length!==state.challenge.length||
        !timingSafeEqual(Buffer.from(challenge),Buffer.from(state.challenge))||state.sid!==sessionId||state.workspace!==workspaceId) {
        redirect('invalid');return;
      }
      if (req.query.error) {redirect('declined');return;}
      const token = await googleToken(settings,{grant_type:'authorization_code',code:z.string().min(1).max(2048).parse(req.query.code),
        redirect_uri:settings.redirect,code_verifier:verifier});
      if (!token.refresh_token || !token.scope?.split(' ').includes(sendScope)) {redirect('permissions');return;}
      const email = await senderEmail(token.access_token);
      const refreshToken = encryptToken(token.refresh_token,settings.key,workspaceId);
      await Workspace.updateOne({_id:workspaceId},{$set:{gmail:{email,refreshToken,connectedAt:new Date()}}});
      redirect('connected');
    } catch {redirect('failed');}
  });
  router.delete('/connection',async(req,res)=>{
    await Workspace.updateOne({_id:identity(req).workspaceId},{$unset:{gmail:1}});
    res.json({data:null});
  });
  router.post('/leads/:id/send',async(req,res)=>{
    if (!settings) throw new HttpError(503,'Gmail is not configured on the API server.');
    const workspace = identity(req).workspaceId;
    const filter = {_id:z.string().regex(/^[a-f0-9]{24}$/).parse(req.params.id),workspace};
    const {revision} = z.object({revision:draftRevision}).parse(req.body);
    const lead = await Lead.findOne(filter).select('email draft').lean();
    if (!lead) throw new HttpError(404,'Lead not found.');
    const draft = lead.draft;
    if (!draft || draft.status!=='Approved'||draft.revision!==revision||draft.recipient!==lead.email||draft.delivery) {
      throw new HttpError(409,'This draft is ineligible for delivery. Check approval, recipient, and delivery status.');
    }
    const account = await Workspace.findById(workspace).select('+gmail.refreshToken').lean();
    const gmail = account?.gmail;
    if (!gmail?.email || !gmail.refreshToken) throw new HttpError(409,'Connect Gmail before sending.');
    const token = await googleToken(settings,{grant_type:'refresh_token',refresh_token:decryptToken(gmail.refreshToken,settings.key,workspace)});
    const linked = await Workspace.exists({_id:workspace,'gmail.refreshToken':gmail.refreshToken});
    if (!linked) throw new HttpError(409,'The Gmail connection changed. Try again.');
    const attemptedAt = new Date();
    const claim = {...filter,email:lead.email,'draft.status':'Approved','draft.revision':revision,'draft.delivery':{$exists:false}};
    if (!(await Lead.updateOne(claim,{$set:{'draft.delivery':{status:'Sending',attemptedAt}}})).modifiedCount) {
      throw new HttpError(409,'Another request changed or claimed this draft.');
    }
    const delivery = {...filter,'draft.revision':revision,'draft.delivery.status':'Sending'};
    let response:Response|undefined;
    try {
      response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',
        headers:{authorization:'Bearer '+token.access_token,'content-type':'application/json'},
        body:JSON.stringify({raw:gmailMessage(gmail.email,draft.recipient,draft.subject,draft.body)}),
        signal:AbortSignal.timeout(25_000),redirect:'error'});
      await response.body?.cancel().catch(()=>undefined);
    } catch {
      // A transport failure can occur after Gmail accepts the message.
    }
    if (response?.ok) {
      const sentAt = new Date();
      await Lead.updateOne(delivery,{$set:{'draft.delivery.status':'Sent','draft.delivery.sentAt':sentAt},
        $push:{activity:{text:'Approved email accepted by Gmail'}}});
      await Workspace.updateOne({_id:workspace,'gmail.refreshToken':gmail.refreshToken},{$set:{'gmail.lastSentAt':sentAt}});
      res.json({data:{status:'Sent',sentAt}});return;
    }
    if (response && [400,401,403,404,429].includes(response.status)) {
      await Lead.updateOne(delivery,{$unset:{'draft.delivery':1}});
      throw new HttpError(502,'Gmail rejected the message. Check your connection, recipient, or quota before trying again.');
    }
    await Lead.updateOne(delivery,{$set:{'draft.delivery.status':'Unconfirmed'},
      $push:{activity:{text:'Gmail delivery could not be confirmed'}}});
    throw new HttpError(502,'Gmail delivery could not be confirmed. Check your Sent folder before taking further action.');
  });
  return router;
}
