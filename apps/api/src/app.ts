import { extname } from 'node:path';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import { Workspace } from './models';
import { ZodError } from 'zod';
import { authenticate, browserMutation, HttpError, identity, type Config } from './middleware/security';
import { authRoutes } from './routes/auth';
import { captureRoutes, leadRoutes, workspaceRoutes } from './routes/leads';
import { gmailRoutes } from './routes/gmail';
import { outboundRoutes } from './routes/outbound';
import { operationsRoutes } from './routes/operations';
import { aiRoutes } from './routes/ai';
import { dashboardRoutes } from './routes/dashboard';

export function createApp(config:Config,webRoot?:string) {
  const app = express();
  app.disable('x-powered-by');
  if (config.TRUST_PROXY === '1') app.set('trust proxy',1);
  app.use(helmet(),express.json({limit:'24kb'}),cookieParser());
  app.use('/api',(_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  app.use('/api',rateLimit({windowMs:60_000,limit:300,standardHeaders:'draft-8',legacyHeaders:false,
    handler:()=>{throw new HttpError(429,'Too many requests. Try again later.');}}));
  app.get('/api/health',(_req,res)=>{res.json({data:{status:'ok'}});});
  app.use('/api',captureRoutes);
  app.use('/api',browserMutation(config));
  app.use('/api/auth',authRoutes(config));
  app.use('/api',authenticate(config));
  app.use('/api',async (req,_res,next)=>{
    const path = req.path.toLowerCase().replace(/\/$/,'');
    const external = path==='/gmail/callback'||(req.method!=='GET'&&(
      path.startsWith('/gmail/')||path==='/workspace/ingestion-token'||path==='/ai/settings'||
      /^\/ai\/leads\/[^/]+\/qualify\/?$/i.test(path)||
      (req.method==='POST'&&/^\/ai\/leads\/[^/]+\/draft\/?$/i.test(path))));
    if (external&&await Workspace.exists({_id:identity(req).workspaceId,demo:true})) {
      throw new HttpError(403,'External actions are unavailable in the demo workspace.');
    }
    next();
  });
  app.use('/api/gmail',gmailRoutes(config));
  app.use('/api/outbound',outboundRoutes(config));
  app.use('/api/operations',operationsRoutes);
  app.use('/api/ai',aiRoutes(config));
  app.use('/api/leads',leadRoutes);
  app.use('/api/workspace',workspaceRoutes);
  app.use('/api/dashboard',dashboardRoutes);
  app.use('/api',(_req,_res,next)=>next(new HttpError(404,'API resource not found.')));
  if (webRoot) {
    app.use('/assets',express.static(webRoot+'/assets',{maxAge:'1y',immutable:true,index:false}));
    app.use(express.static(webRoot,{index:false}));
    app.get('/{*path}',(req,res,next)=>{
      if (extname(req.path)||!req.accepts('html')) {next();return;}
      res.set('Cache-Control','no-cache').sendFile('index.html',{root:webRoot});
    });
  }
  app.use((_req,_res,next)=>next(new HttpError(404,'Resource not found.')));
  const errors:ErrorRequestHandler = (error,_req,res,_next) => {
    if (error instanceof HttpError) {res.status(error.status).json({error:{message:error.message}});return;}
    if (error instanceof ZodError) {
      res.status(422).json({error:{message:error.issues.map(issue=>[issue.path.join('.'),issue.message].filter(Boolean).join(' · ')).join('. ')}});return;
    }
    if (error?.code === 11000) {res.status(409).json({error:{message:'A record with this email already exists.'}});return;}
    if (error?.type === 'entity.parse.failed' || error?.type === 'entity.too.large') {
      res.status(error.status).json({error:{message:'Request body is invalid or too large.'}});return;
    }
    console.error('Unhandled API error',error instanceof Error ? error.name : 'Unknown');
    res.status(500).json({error:{message:'Something went wrong. Please try again.'}});
  };
  app.use(errors);
  return app;
}
