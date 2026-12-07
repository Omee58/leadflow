import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import type { Config } from '../middleware/security';

export const integrationJobs = ['sheetsJob','telegramJob'] as const;
export type IntegrationJob = typeof integrationJobs[number];
export const sheetTitle = 'LeadFlow Leads';
export function outboundSettings(config:Config) {
  const workspace = /^[a-f0-9]{24}$/.test(config.OUTBOUND_WORKSPACE_ID??'') ? config.OUTBOUND_WORKSPACE_ID : undefined;
  const spreadsheet = /^[\w-]+$/.test(config.SHEETS_SPREADSHEET_ID??'')&&config.SHEETS_SERVICE_ACCOUNT_FILE
    ? config.SHEETS_SPREADSHEET_ID : undefined;
  const telegram = /^\d+:[\w-]+$/.test(config.TELEGRAM_BOT_TOKEN??'')&&/^-?\d+$/.test(config.TELEGRAM_CHAT_ID??'')
    ? config.TELEGRAM_CHAT_ID : undefined;
  return {workspace,spreadsheet,telegram};
}
export const fingerprint = (value:string) => createHash('sha256').update(value).digest('hex');
export class OutboundError extends Error {
  constructor(message:string,readonly outcome:'retry'|'failed'|'unknown') {super(message);}
}
const tokenUrl = 'https://oauth2.googleapis.com/token';
const serviceAccount = z.object({client_email:z.email(),private_key:z.string().min(1),private_key_id:z.string().optional()});
const accessToken = z.object({access_token:z.string().min(1)});
async function sheetToken(file:string) {
  let assertion:string;
  try {
    const account = serviceAccount.parse(JSON.parse(await readFile(file,'utf8')));
    assertion = jwt.sign({scope:'https://www.googleapis.com/auth/spreadsheets'},account.private_key,{
      algorithm:'RS256',issuer:account.client_email,audience:tokenUrl,expiresIn:'5m',...(account.private_key_id&&{keyid:account.private_key_id}),
    });
  } catch {throw new OutboundError('The Sheets service account file is missing or invalid.','failed');}
  const response = await fetch(tokenUrl,{method:'POST',
    body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),
    signal:AbortSignal.timeout(15_000),redirect:'error'});
  if (!response.ok) {
    await response.body?.cancel().catch(()=>undefined);
    throw new OutboundError('Google rejected service account authorization. Check the key and project.',response.status>=500||response.status===429?'retry':'failed');
  }
  const result = accessToken.safeParse(await response.json());
  if (!result.success) throw new OutboundError('Google returned an invalid token response.','retry');
  return result.data.access_token;
}
export async function writeSheetRow(config:Config,spreadsheet:string,row:number,values:(string|number)[]) {
  const token = await sheetToken(config.SHEETS_SERVICE_ACCOUNT_FILE!);
  const range = encodeURIComponent("'"+sheetTitle+"'!A"+row+':H'+row);
  const url = 'https://sheets.googleapis.com/v4/spreadsheets/'+spreadsheet+'/values/'+range;
  const headers = {authorization:'Bearer '+token,'content-type':'application/json'};
  const read = await fetch(url,{headers,signal:AbortSignal.timeout(15_000),redirect:'error'});
  if (!read.ok) {
    await read.body?.cancel().catch(()=>undefined);
    throw new OutboundError('Sheets could not read the reserved row. Check access, tab name, and row capacity.',
      read.status>=500||read.status===429?'retry':'failed');
  }
  const existing = z.object({values:z.array(z.array(z.unknown())).optional()}).parse(await read.json()).values?.[0];
  if (existing?.some(cell=>cell!==''&&cell!==null)&&existing[0]!==values[0]) {
    throw new OutboundError('The reserved Sheets row contains other data. Check for edits or use a fresh spreadsheet.','failed');
  }
  const response = await fetch(url+'?valueInputOption=RAW',{
    method:'PUT',headers,
    body:JSON.stringify({values:[values]}),signal:AbortSignal.timeout(20_000),redirect:'error',
  });
  await response.body?.cancel().catch(()=>undefined);
  if (!response.ok) throw new OutboundError('Sheets rejected the update. Check editor access, tab name, and row capacity.',
    response.status>=500||response.status===429?'retry':'failed');
}
export async function sendTelegramAlert(config:Config,chat:string,leadId:string,score:number) {
  let response:Response;
  try {
    response = await fetch('https://api.telegram.org/bot'+config.TELEGRAM_BOT_TOKEN+'/sendMessage',{
      method:'POST',headers:{'content-type':'application/json'},redirect:'error',signal:AbortSignal.timeout(20_000),
      body:JSON.stringify({chat_id:chat,text:'New hot lead in LeadFlow AI ('+score+'/100).\n'+new URL('/leads/'+leadId,config.APP_ORIGIN).href}),
    });
  } catch {throw new OutboundError('Telegram did not confirm the alert. Check the destination chat.','unknown');}
  const data = z.object({ok:z.boolean()}).safeParse(await response.json().catch(()=>null));
  if (response.ok&&data.success&&data.data.ok) return;
  if (response.status===429 && data.success && !data.data.ok) {
    throw new OutboundError('Telegram rate limited the alert.','retry');
  }
  if ([400,401,403,404].includes(response.status)) {
    throw new OutboundError('Telegram rejected the alert. Check bot access and chat ID.','failed');
  }
  throw new OutboundError('Telegram did not confirm the alert. Check the destination chat.','unknown');
}
