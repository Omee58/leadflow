import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { HttpError, type Config } from '../middleware/security';

export const sendScope = 'https://www.googleapis.com/auth/gmail.send';
export const emailScope = 'https://www.googleapis.com/auth/userinfo.email';
export function googleSettings(config:Config) {
  const {GOOGLE_CLIENT_ID:id,GOOGLE_CLIENT_SECRET:secret,INTEGRATION_ENCRYPTION_KEY:key} = config;
  if (!id || !secret || !key) return null;
  return {id,secret,key:Buffer.from(key,'hex'),redirect:new URL('/api/gmail/callback',config.APP_ORIGIN).href};
}
type Settings = NonNullable<ReturnType<typeof googleSettings>>;
export function encryptToken(value:string,key:Buffer,workspace:string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(workspace));
  const encrypted = Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return [iv,cipher.getAuthTag(),encrypted].map(part=>part.toString('base64url')).join('.');
}
export function decryptToken(value:string,key:Buffer,workspace:string) {
  try {
    const [iv,tag,encrypted] = value.split('.').map(part=>Buffer.from(part,'base64url'));
    const cipher = createDecipheriv('aes-256-gcm',key,iv);
    cipher.setAAD(Buffer.from(workspace));
    cipher.setAuthTag(tag);
    return Buffer.concat([cipher.update(encrypted),cipher.final()]).toString('utf8');
  } catch {throw new HttpError(409,'Gmail credentials could not be read. Reconnect Gmail.');}
}
const tokenResponse = z.object({access_token:z.string().min(1),refresh_token:z.string().min(1).optional(),scope:z.string().optional()});
export async function googleToken(settings:Settings,params:Record<string,string>) {
  let response:Response;
  try {
    response = await fetch('https://oauth2.googleapis.com/token',{method:'POST',
      body:new URLSearchParams({...params,client_id:settings.id,client_secret:settings.secret}),
      signal:AbortSignal.timeout(15_000),redirect:'error'});
  } catch {throw new HttpError(502,'Google authorization could not be reached. Try again.');}
  if (!response.ok) {
    await response.body?.cancel().catch(()=>undefined);
    throw new HttpError(response.status===400||response.status===401?409:502,'Google authorization failed. Check configuration or reconnect Gmail.');
  }
  const parsed = tokenResponse.safeParse(await response.json().catch(()=>null));
  if (!parsed.success) throw new HttpError(502,'Google returned an invalid authorization response.');
  return parsed.data;
}
export async function senderEmail(accessToken:string) {
  const response = await fetch('https://www.googleapis.com/oauth2/v2/userinfo',{
    headers:{authorization:'Bearer '+accessToken},signal:AbortSignal.timeout(15_000),redirect:'error'});
  if (!response.ok) throw new HttpError(502,'Google could not verify the sender account.');
  return z.object({email:z.email(),verified_email:z.literal(true)}).parse(await response.json()).email;
}
function encodeSubject(subject:string) {
  const words:string[] = [];
  let part = '';
  for (const char of subject) {
    if (Buffer.byteLength(part+char)>42) {
      words.push(part);
      part = '';
    }
    part += char;
  }
  words.push(part);
  return words.map(word=>'=?UTF-8?B?'+Buffer.from(word).toString('base64')+'?=').join('\r\n ');
}
export function gmailMessage(sender:string,recipient:string,subject:string,body:string) {
  const content = Buffer.from(body.replace(/\r\n|\r|\n/g,'\r\n')).toString('base64').match(/.{1,76}/g)?.join('\r\n') ?? '';
  const message = ['From: '+sender,'To: '+recipient,'Subject: '+encodeSubject(subject),'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',content].join('\r\n');
  return Buffer.from(message).toString('base64url');
}
