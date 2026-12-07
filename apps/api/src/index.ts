import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import mongoose from 'mongoose';
import { startOutboundWorker } from './services/outbound-worker';
import { startQualificationWorker } from './services/qualification-worker';
import { createApp } from './app';
import { configSchema } from './middleware/security';
import { Lead, Session, User, Workspace } from './models';

const config = configSchema.parse(process.env);
try {
  const webRoot = config.NODE_ENV==='production'?resolve('apps/web/dist'):undefined;
  if (webRoot) await access(webRoot+'/index.html');
  await mongoose.connect(config.MONGO_URI);
  await Promise.all([Lead.init(),Session.init(),User.init(),Workspace.init()]);
  const stopWorker = startQualificationWorker(config);
  const stopOutbound = startOutboundWorker(config);
  const server = createApp(config,webRoot).listen(config.PORT,config.HOST??'0.0.0.0',()=>console.log('LeadFlow API listening on port '+config.PORT));
  function shutdown() {
    server.close(async ()=>{await Promise.all([stopWorker(),stopOutbound()]);await mongoose.disconnect();process.exit(0);});
  }
  process.once('SIGTERM',shutdown);
  process.once('SIGINT',shutdown);
} catch (error) {
  console.error('API startup failed',error instanceof Error ? error.name : 'Unknown');
  process.exit(1);
}
