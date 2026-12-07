import type { Request, RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { Session, User } from '../models';

export class HttpError extends Error {
  constructor(readonly status:number, message:string) { super(message); }
}
export const configSchema = z.object({
  MONGO_URI:z.string().min(1), JWT_SECRET:z.string().min(32),
  APP_ORIGIN:z.url(), PORT:z.coerce.number().int().min(1).default(4000),
  HOST:z.string().trim().min(1).optional(),
  OUTBOUND_WORKSPACE_ID:z.string().trim().optional(),
  SHEETS_SPREADSHEET_ID:z.string().trim().optional(),
  SHEETS_SERVICE_ACCOUNT_FILE:z.string().trim().optional(),
  TELEGRAM_BOT_TOKEN:z.string().trim().optional(),
  TELEGRAM_CHAT_ID:z.string().trim().optional(),
  GOOGLE_CLIENT_ID:z.string().trim().optional(),
  GOOGLE_CLIENT_SECRET:z.string().trim().optional(),
  INTEGRATION_ENCRYPTION_KEY:z.string().trim().regex(/^(?:[a-fA-F0-9]{64})?$/).optional(),
  GEMINI_API_KEY:z.string().trim().optional(),
  GEMINI_MODEL:z.string().regex(/^gemini-[a-z0-9.-]+$/).optional(),
  NODE_ENV:z.string().default('development'), TRUST_PROXY:z.enum(['0','1']).default('0'),
});
export type Config = z.infer<typeof configSchema>;
export const cookieName = 'leadflow_session';
export const cookieOptions = (config:Config) => ({
  httpOnly:true, secure:config.NODE_ENV === 'production', sameSite:'lax' as const, path:'/',
});
export type Identity = {userId:string; workspaceId:string; sessionId:string; name:string; email:string};
export const identity = (request:Request) => request.res!.locals.identity as Identity;
const claims = z.object({sub:z.string().regex(/^[a-f0-9]{24}$/),sid:z.string().regex(/^[a-f0-9]{24}$/)});
export function authenticate(config:Config):RequestHandler {
  return async (req,res,next) => {
    let token;
    try {
      token = claims.parse(jwt.verify(req.cookies[cookieName] ?? '',config.JWT_SECRET,{algorithms:['HS256']}));
    } catch { throw new HttpError(401,'Sign in to continue.'); }
    const session = await Session.exists({_id:token.sid,user:token.sub,expiresAt:{$gt:new Date()}});
    const user = session && await User.findById(token.sub);
    if (!user) throw new HttpError(401,'Sign in to continue.');
    res.locals.identity = {userId:token.sub,workspaceId:String(user.workspace),sessionId:token.sid,name:user.name,email:user.email};
    next();
  };
}
export function browserMutation(config:Config):RequestHandler {
  return (req,_res,next) => {
    if (!['GET','HEAD','OPTIONS'].includes(req.method) &&
      (req.get('origin') !== new URL(config.APP_ORIGIN).origin || req.get('x-leadflow-request') !== '1')) {
      throw new HttpError(403,'Request origin could not be verified.');
    }
    next();
  };
}
