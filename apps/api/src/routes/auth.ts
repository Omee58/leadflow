import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { Session, User, Workspace } from '../models';
import { authenticate, cookieName, cookieOptions, HttpError, identity, type Config } from '../middleware/security';
import { hashPassword, verifyPassword } from '../services/security';

const fields = z.object({email:z.email().trim().toLowerCase().max(254),password:z.string().min(10).max(128)});
const register = fields.extend({name:z.string().trim().min(1).max(100),workspace:z.string().trim().min(1).max(100)});
export const localDemoEmail = 'leadflow-demo@example.test';
const duration = 60 * 60 * 24 * 7;

export function authRoutes(config:Config) {
  const router = Router();
  router.get('/me',authenticate(config),async (req,res) => {
    const {name,email,workspaceId} = identity(req);
    const workspace = await Workspace.findById(workspaceId).select('name demo').lean();
    if (!workspace) throw new HttpError(401,'Workspace unavailable.');
    res.json({data:{name,email,workspace}});
  });
  router.post('/logout',authenticate(config),async (req,res) => {
    await Session.deleteOne({_id:identity(req).sessionId,user:identity(req).userId});
    res.clearCookie(cookieName,cookieOptions(config)).json({data:null});
  });
  router.use(rateLimit({windowMs:15*60_000,limit:30,standardHeaders:'draft-8',legacyHeaders:false,
    handler:()=>{throw new HttpError(429,'Too many sign-in attempts. Try again later.');}}));
  router.post(['/register','/login','/demo'],async (req,res) => {
    const isRegistration = req.path === '/register';
    let user;
    if (isRegistration) {
      const data = register.parse(req.body);
      const password = await hashPassword(data.password);
      const workspace = await Workspace.create({name:data.workspace});
      try {
        user = await User.create({name:data.name,email:data.email,password,workspace:workspace._id});
      } catch (error) {
        await Workspace.deleteOne({_id:workspace._id});
        throw error;
      }
    } else if (req.path==='/demo') {
      if (config.NODE_ENV!=='development') throw new HttpError(404,'The local demo is unavailable.');
      user = await User.findOne({email:localDemoEmail});
      if (!user || !(await Workspace.exists({_id:user.workspace,demo:true}))) {
        throw new HttpError(404,'The local demo has not been seeded.');
      }
    } else {
      const data = fields.parse(req.body);
      user = await User.findOne({email:data.email}).select('+password');
      // Equalize password derivation cost when the email is unknown.
      const matches = await verifyPassword(data.password,user?.password ?? '00000000000000000000000000000000:'+'00'.repeat(64));
      if (!user || !matches) throw new HttpError(401,'Email or password is incorrect.');
    }
    const session = await Session.create({user:user._id,expiresAt:new Date(Date.now()+duration*1000)});
    const token = jwt.sign({sid:String(session._id)},config.JWT_SECRET,{subject:String(user._id),expiresIn:duration});
    res.cookie(cookieName,token,{...cookieOptions(config),maxAge:duration*1000})
      .status(isRegistration ? 201 : 200).json({data:null});
  });
  return router;
}
