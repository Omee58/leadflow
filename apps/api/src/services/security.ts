import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
export async function hashPassword(password:string) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await derive(password,salt,64) as Buffer).toString('hex');
}
export async function verifyPassword(password:string, stored:string) {
  const [salt,hash] = stored.split(':');
  return timingSafeEqual(await derive(password,salt,64) as Buffer, Buffer.from(hash,'hex'));
}
export const digest = (value:string) => createHash('sha256').update(value).digest('hex');
