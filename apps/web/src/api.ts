export class ApiError extends Error {
  constructor(readonly status:number,message:string) {super(message);}
}
export async function api<T>(path:string,method='GET',payload?:unknown):Promise<T> {
  const response = await fetch('/api'+path,{method,headers:{'x-leadflow-request':'1',
    ...(payload!==undefined && {'content-type':'application/json'})},
    ...(payload!==undefined && {body:JSON.stringify(payload)})});
  const body = await response.json().catch(()=>null);
  if (!response.ok) throw new ApiError(response.status,body?.error?.message ?? 'The service is unavailable. Try again.');
  return body.data;
}
export type Account = {name:string;email:string;workspace:{_id:string;name:string;demo?:boolean}};
